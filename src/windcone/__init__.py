"""windcone - self-hosted global weather forecasts on your own GPU."""

import os

# Earth2Studio keeps arrays in CuPy by default. CuPy cannot spill to host memory,
# so on a 16 GB card the model plus one input tensor no longer fit and allocation
# fails outright. Torch tensors spill instead, which is slow but works. Both
# variables must be set before torch or earth2studio is imported anywhere.
os.environ.setdefault("EARTH2STUDIO_DISABLE_RMM", "1")
os.environ.setdefault("EARTH2STUDIO_ARRAY_BACKEND", "torch")

__version__ = "0.3.0"
