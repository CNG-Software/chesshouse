"""The original networks (ONNX) as one float16 weight file, in the order src/net.ts reads them:
convert.py OUT.bin first.onnx second.onnx ..."""

import os
import sys

import onnx
from onnx import numpy_helper

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves it out

from net import ORDER

with open(sys.argv[1], "wb") as f:
    for path in sys.argv[2:]:
        layers = {i.name: numpy_helper.to_array(i) for i in onnx.load(path).graph.initializer}
        for key in ORDER:
            f.write(layers["net." + key].astype("<f2").tobytes())
