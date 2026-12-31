"""What the full-precision network says of one board, for check-scan to hold our network code to:
probe.py WEIGHTS.pt fixtures/scan/network.json OUT.json  (the board is taken from the old file)"""

import base64
import json
import os
import sys

import numpy as np
import torch

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves it out

import net

weights, old, out = sys.argv[1:]
with open(old) as f:
    board = json.load(f)["board"]
pixels = np.frombuffer(base64.b64decode(board), np.uint8).copy().reshape(1, 256, 256)
model = net.TileNet()
model.load_state_dict(torch.load(weights, weights_only=True))
with torch.no_grad():
    said = net.together([model.eval()], net.tiles(torch.from_numpy(pixels).float()))
with open(out, "w") as f:
    json.dump({"board": board, "probs": [round(v, 6) for v in said.flatten().tolist()]}, f)
print(len(said.flatten()), "numbers")
