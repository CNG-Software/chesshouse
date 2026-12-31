"""Teaches the tile network old print without letting it forget the rest: train.py OUT.bin

It starts from one of the shipped networks. A batch holds real old boards with a person's labels;
boards drawn with the app's piece sets, whose answers must also stay close to the old networks'; and
the same pieces bent out of shape, where the old networks' answers are the only teacher. The last
kind is what keeps piece sets that are on no page here.

Environment (defaults in brackets):
  VAL    books to hold out, colon separated       BOOKS  books to train on (all other labels)
  INIT   weight file to start from (tiles.bin)    START  which network in it (1)
  TEACH  the old networks (tiles.bin)             SETS   piece sets to draw with (0123)
  NOLD, NMOD, NODD  boards of each kind a batch (20, 12, 8)
  STEPS (3000)  LR (6e-4)  HOLD, the teachers' weight (1)  CAP, boards a book (150)  SEED (1)"""

import copy
import json
import os
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves it out

import boards
import net
from augment import Modern, old

DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"


def option(name, default):
    return type(default)(os.environ.get(name, default))


def load(book):
    with open(f"labels/{book}.json") as f:
        rows = json.load(f)
    images = torch.from_numpy(np.array(boards.stack(book, rows)))
    return images, torch.tensor([r["lab"] for r in rows])


def flat(images):
    """As the reader would flatten them."""
    return F.avg_pool2d(images[:, None, 64:576, 64:576].float(), 2)[:, 0]


def score(nets, images, lab):
    """Squares wrong, boards with one wrong, boards; of the squares that have a label."""
    wrong = []
    with torch.no_grad():
        for i in range(0, len(images), 32):
            p = net.together(nets, net.tiles(flat(images[i : i + 32].to(DEVICE))))
            said, right = p.argmax(1).view(-1, 64).cpu(), lab[i : i + 32]
            wrong.append((said != right) & (right >= 0))
    wrong = torch.cat(wrong)
    return int(wrong.sum()), int(wrong.any(1).sum()), len(wrong)


def main(out):
    torch.manual_seed(option("SEED", 1))
    np.random.seed(option("SEED", 1))
    split = lambda name: [b for b in os.environ.get(name, "").split(":") if b]
    held = split("VAL")
    names = sorted(f[:-5] for f in os.listdir("labels") if f.endswith(".json"))
    names = split("BOOKS") or [b for b in names if b not in held]
    data, val = {b: load(b) for b in names}, {b: load(b) for b in held}
    print({b: len(v[0]) for b, v in data.items()}, "held out", list(val), flush=True)

    # Every book counts alike up to CAP boards, however many it has.
    cap = option("CAP", 150)
    images = torch.cat([v[0] for v in data.values()]).to(DEVICE)
    lab = torch.cat([v[1] for v in data.values()]).to(DEVICE)
    weight = [torch.full((len(v[0]),), min(1.0, cap / len(v[0]))) for v in data.values()]
    weight = torch.cat(weight)

    teachers = [n.to(DEVICE) for n in net.read(option("TEACH", "tiles.bin"))]
    model = net.TileNet(0.2).to(DEVICE)
    model.load_state_dict(net.read(option("INIT", "tiles.bin"))[option("START", 1)].state_dict())
    average = copy.deepcopy(model).eval()

    raw = torch.from_numpy(np.fromfile("pieces.bin", np.uint8).reshape(-1, 128, 128, 2).copy())
    sets = [int(c) for c in option("SETS", "0123")]
    drawn = Modern(raw, sets, DEVICE)
    unseen = Modern(raw, [i for i in range(6) if i not in sets] or [0], DEVICE)

    steps, rate, hold = option("STEPS", 3000), option("LR", 6e-4), option("HOLD", 1.0)
    n_old, n_modern, n_odd = option("NOLD", 20), option("NMOD", 12), option("NODD", 8)
    optimizer = torch.optim.AdamW(model.parameters(), lr=rate, weight_decay=1e-4)
    schedule = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, rate, total_steps=steps, pct_start=0.08
    )
    # Rare pieces weigh more, but not in full proportion.
    known = lab >= 0
    each = weight.to(DEVICE).repeat_interleave(64).view(-1, 64)[known]
    count = torch.bincount(lab[known], weights=each, minlength=13).cpu()
    rare = (count.sum() / 13 / count.clamp(min=1)) ** 0.4
    rare = (rare / rare[1:].mean()).to(DEVICE)

    def taught(x):
        return net.together(teachers, x)

    def close(z, said):
        return F.kl_div(F.log_softmax(z, 1), said, reduction="batchmean")

    started, total = time.time(), 0
    for i in range(1, steps + 1):
        pick = torch.multinomial(weight, n_old, replacement=True).to(DEVICE)
        with torch.no_grad():
            x1, y1 = net.tiles(old(images[pick]) * 255), lab[pick].view(-1)
            x2, y2 = drawn(n_modern)
            x2, y2 = net.tiles(x2 * 255), y2.view(-1)
            x3 = net.tiles(drawn(n_odd, 0.6, odd=True)[0] * 255)
            said2, said3 = taught(x2), taught(x3)
        model.train()
        z1, z2, z3 = model(torch.cat([x1, x2, x3])).split([len(x1), len(x2), len(x3)])
        ok = y1 >= 0
        loss = F.cross_entropy(z1[ok], y1[ok], weight=rare, label_smoothing=0.05)
        modern = F.cross_entropy(z2, y2, label_smoothing=0.05) + hold * close(z2, said2)
        loss = loss + n_modern / n_old * modern + n_odd / n_old * 2 * hold * close(z3, said3)
        optimizer.zero_grad()
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        schedule.step()
        total += loss.detach()
        with torch.no_grad():
            for a, b in zip(average.parameters(), model.parameters()):
                a.lerp_(b, max(0.002, 1 / i))
        if i % 500 == 0 or i == steps:
            with torch.no_grad():
                torch.manual_seed(99)
                x, y = unseen(100)
                x, y = net.tiles(x * 255), y.view(-1)
                new, was = (
                    int((net.together(n, x).argmax(1) != y).sum()) for n in ([average], teachers)
                )
                torch.manual_seed(1000 + i)
            books = {b: score([average], *v) for b, v in val.items()}
            print(i, f"loss {total.item() / 500:.3f}", flush=True)
            print(f"  drawn boards: {new} of 6400 squares wrong (old networks {was})")
            print("  held out (squares, boards, of):", books, f"{time.time() - started:.0f}s")
            total = 0
    average.cpu()
    net.write(out, [average])
    torch.save(average.state_dict(), out.removesuffix(".bin") + ".pt")


if __name__ == "__main__":
    main(sys.argv[1])
