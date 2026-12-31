"""The tile network in torch, read from and written to the shipped weight file (float16)."""

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

LAYERS = ("conv1", "conv2", "conv3", "fc1", "fc2")
ORDER = [f"{layer}.{kind}" for layer in LAYERS for kind in ("weight", "bias")]


class TileNet(nn.Module):
    """One 32x32 grey tile (0..1) in, 13 scores out, in the order of boards.LABELS."""

    def __init__(self, drop=0.0):
        super().__init__()
        self.conv1 = nn.Conv2d(1, 32, 3, padding=1)
        self.conv2 = nn.Conv2d(32, 64, 3, padding=1)
        self.conv3 = nn.Conv2d(64, 64, 3, padding=1)
        self.fc1 = nn.Linear(1024, 256)
        self.fc2 = nn.Linear(256, 13)
        self.drop = nn.Dropout(drop)

    def hidden(self, x):
        x = x.reshape(-1, 1, 32, 32)
        for conv in (self.conv1, self.conv2, self.conv3):
            x = F.max_pool2d(F.relu(conv(x)), 2)
        return F.relu(self.fc1(x.flatten(1)))

    def forward(self, x):
        return self.fc2(self.drop(self.hidden(x)))


def read(path):
    """Every network in a weight file."""
    raw = np.fromfile(path, "<f2").astype(np.float32)
    nets, at = [], 0
    while at < len(raw):
        net = TileNet()
        state = net.state_dict()
        for key in ORDER:
            size = state[key].numel()
            state[key] = torch.from_numpy(raw[at : at + size].copy()).reshape(state[key].shape)
            at += size
        net.load_state_dict(state)
        nets.append(net.eval())
    return nets


def write(path, nets):
    with open(path, "wb") as f:
        for net in nets:
            state = net.state_dict()
            for key in ORDER:
                f.write(state[key].cpu().numpy().astype("<f2").tobytes())


def tiles(boards):
    """(N, 256, 256) at 0..255 -> (N * 64, 1024) at 0..1."""
    cut = boards.reshape(-1, 8, 32, 8, 32).permute(0, 1, 3, 2, 4)
    return cut.reshape(-1, 1024) / 255


def together(nets, x):
    """What the reader uses: the networks' probabilities, averaged."""
    return sum(F.softmax(net(x), 1) for net in nets) / len(nets)
