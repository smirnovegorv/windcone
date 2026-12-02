// Wind particles: positions live in Web Mercator space, trails fade on a canvas
// overlay above the map. No WebGL, no per-frame allocations.

const WIND_SCALE = 4; // matches the server packing: R = u * 4 + 128

class WindParticles {
  constructor(map, canvas) {
    this.map = map;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.field = null;
    this.particles = [];
    this.running = false;
    this.rafId = null;
    this.last = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    this.resize();
  }

  resize() {
    const width = this.map.getContainer().clientWidth;
    const height = this.map.getContainer().clientHeight;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  async loadField(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`wind field: ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob());

    const off = document.createElement("canvas");
    off.width = bitmap.width;
    off.height = bitmap.height;
    const context = off.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;

    const count = bitmap.width * bitmap.height;
    const u = new Float32Array(count);
    const v = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      u[i] = (pixels[i * 4] - 128) / WIND_SCALE;
      v[i] = (pixels[i * 4 + 1] - 128) / WIND_SCALE;
    }
    this.field = { u, v, width: bitmap.width, height: bitmap.height };
    this.seed();
  }

  sample(x, y) {
    const field = this.field;
    if (!field) return [0, 0];

    const lon = x * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
    const gx = Math.min(Math.max(((lon + 180) / 360) * (field.width - 1), 0), field.width - 1.001);
    const gy = Math.min(Math.max(((90 - lat) / 180) * (field.height - 1), 0), field.height - 1.001);

    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const i00 = y0 * field.width + x0;

    const u = (field.u[i00] * (1 - fx) + field.u[i00 + 1] * fx) * (1 - fy)
            + (field.u[i00 + field.width] * (1 - fx) + field.u[i00 + field.width + 1] * fx) * fy;
    const v = (field.v[i00] * (1 - fx) + field.v[i00 + 1] * fx) * (1 - fy)
            + (field.v[i00 + field.width] * (1 - fx) + field.v[i00 + field.width + 1] * fx) * fy;
    return [u, v];
  }

  bounds() {
    const bottomLeft = maplibregl.MercatorCoordinate.fromLngLat(
      this.map.unproject([0, this.height]).toArray());
    const topRight = maplibregl.MercatorCoordinate.fromLngLat(
      this.map.unproject([this.width, 0]).toArray());
    return { left: bottomLeft.x, right: topRight.x, bottom: bottomLeft.y, top: topRight.y };
  }

  particleCount() {
    return Math.round(Math.min(2600, Math.max(500, (this.width * this.height) / 900)));
  }

  spawn(particle, box) {
    particle.x = box.left + Math.random() * (box.right - box.left);
    particle.y = box.top + Math.random() * (box.bottom - box.top);
    particle.age = 0;
    particle.life = 0.55 + Math.random() * 0.55;
    particle.tail = 0;
  }

  seed() {
    const box = this.bounds();
    const count = this.particleCount();
    this.particles = Array.from({ length: count }, () => {
      const particle = {};
      this.spawn(particle, box);
      particle.age = Math.random() * particle.life;
      return particle;
    });
  }

  toScreen(x, y, box) {
    return [
      ((x - box.left) / (box.right - box.left)) * this.width,
      ((y - box.top) / (box.bottom - box.top)) * this.height,
    ];
  }

  step(now) {
    if (!this.running) return;
    try {
      this._frame(now);
    } catch (error) {
      const element = document.getElementById("run-info");
      if (element) {
        element.textContent = window.I18n
          ? window.I18n.t("error.windFrame", { error: error.message })
          : "wind frame: " + error.message;
      }
      console.error(error);
      this.rafId = requestAnimationFrame((time) => this.step(time));
    }
  }

  _frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now;
    const box = this.bounds();
    if (!(box.right > box.left) || !(box.bottom > box.top)) {
      this.rafId = requestAnimationFrame((time) => this.step(time));
      return;
    }
    const ctx = this.ctx;

    // Fade the previous frame. destination-out keeps the map underneath intact.
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0, 0, 0, 0.07)";
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = "round";
    ctx.lineWidth = 2.8;

    // Four alpha buckets instead of a style change per particle: one stroke call
    // per bucket keeps the frame cheap even with thousands of particles.
    const segments = [[], [], [], []];

    for (const particle of this.particles) {
      particle.age += dt;
      const [u, v] = this.sample(particle.x, particle.y);
      const speed = Math.hypot(u, v);
      if (!(speed > 0.05)) {
        this.spawn(particle, box);
        continue;
      }

      const latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * particle.y)));
      const cosLat = Math.max(Math.cos(latRad), 0.15);

      // Move in screen pixels, not in Mercator units, so the on-screen speed is
      // independent of zoom. The Mercator-to-pixel factors change with zoom, so
      // converting the per-frame pixel step back to Mercator keeps the particle
      // in the field while its screen trail stays the same length.
      const dirX = u / cosLat;
      const dirY = -v;
      const dirLen = Math.hypot(dirX, dirY) || 1;
      const screenSpeed = Math.min(130, 8 + Math.sqrt(speed) * 16);
      const pixelDx = (dirX / dirLen) * screenSpeed * dt;
      const pixelDy = (dirY / dirLen) * screenSpeed * dt;
      const mercPerPixelX = (box.right - box.left) / this.width;
      const mercPerPixelY = (box.bottom - box.top) / this.height;

      const x0 = ((particle.x - box.left) / (box.right - box.left)) * this.width;
      const y0 = ((particle.y - box.top) / (box.bottom - box.top)) * this.height;
      particle.x += pixelDx * mercPerPixelX;
      particle.y += pixelDy * mercPerPixelY;
      const x1 = ((particle.x - box.left) / (box.right - box.left)) * this.width;
      const y1 = ((particle.y - box.top) / (box.bottom - box.top)) * this.height;

      const jump = Math.abs(x1 - x0) + Math.abs(y1 - y0);
      if (particle.age > particle.life || !Number.isFinite(jump) || jump > 60 ||
          x1 < -20 || x1 > this.width + 20 || y1 < -20 || y1 > this.height + 20) {
        this.spawn(particle, box);
        continue;
      }

      const fade = Math.min(1, particle.age / 0.25) * Math.min(1, (particle.life - particle.age) / 0.4);
      const alpha = (0.45 + Math.min(speed / 14, 1) * 0.4) * fade;
      let bucket = Math.floor(alpha / 0.22);
      if (!Number.isFinite(bucket)) bucket = 0;
      bucket = Math.max(0, Math.min(3, bucket));
      segments[bucket].push(x0, y0, x1, y1);
    }

    for (let bucket = 0; bucket < segments.length; bucket += 1) {
      const segment = segments[bucket];
      if (!segment.length) continue;
      ctx.strokeStyle = `rgba(58, 70, 84, ${0.22 + bucket * 0.2})`;
      ctx.beginPath();
      for (let i = 0; i < segment.length; i += 4) {
        ctx.moveTo(segment[i], segment[i + 1]);
        ctx.lineTo(segment[i + 2], segment[i + 3]);
      }
      ctx.stroke();
    }

    this.rafId = requestAnimationFrame((time) => this.step(time));
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.resize();
    this.seed();
    this.rafId = requestAnimationFrame((time) => this.step(time));
  }

  clear() {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.ctx.clearRect(0, 0, this.width, this.height);
  }
}

window.WindParticles = WindParticles;
