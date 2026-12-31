"""How weight files do on labelled books, square by square: score.py BOOK[:BOOK...] WEIGHTS..."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves it out

import net
from train import DEVICE, load, score

books = {b: load(b) for b in sys.argv[1].split(":")}
for path in sys.argv[2:]:
    nets = [n.to(DEVICE).eval() for n in net.read(path)]
    print(path, len(nets), "network(s)")
    for book, (images, lab) in books.items():
        print("  %-32s %d squares wrong, on %d of %d boards" % (book, *score(nets, images, lab)))
