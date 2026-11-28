"""windcone - self-hosted global weather forecasts on your own GPU."""

import os

# Earth2Studio wants to configure the CUDA memory pool when it is imported.
# In a long-running service Torch may already own the allocator (health checks,
# warm-up), so tell Earth2Studio to keep the existing one. Must happen before
# torch or earth2studio is imported anywhere in the process.
os.environ.setdefault("EARTH2STUDIO_DISABLE_RMM", "1")

__version__ = "0.1.0"
