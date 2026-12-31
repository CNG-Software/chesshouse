"""For a typeface the network can't read yet: groups a book's squares by looks, a row a group, for a
person to name.

cluster.py draw BOOK WEIGHTS out.png [groups]   -> clusters/BOOK.npz and the sheet
cluster.py name BOOK 19:r 34:x ...              -> labels/BOOK.json (x: mixed, leave out)

A group not named keeps the reader's name when 95% of it agrees, and is left out otherwise."""

import json
import os
import sys

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves it out

import net
from boards import LABELS, load, stack

SHOWN, ACROSS = 14, 2


def groups(x, count):
    """k-means, started from squares far apart."""
    g = torch.Generator().manual_seed(1)
    c = x[torch.randint(len(x), (1,), generator=g)]
    for _ in range(count - 1):
        far = torch.cdist(x, c).min(1).values ** 2
        c = torch.cat([c, x[torch.multinomial(far, 1, generator=g)]])
    for _ in range(40):
        a = torch.cdist(x, c).argmin(1)
        c = torch.stack([x[a == k].mean(0) if (a == k).any() else c[k] for k in range(count)])
    return a.numpy()


def draw(book, weights, out, count=40):
    rows = load(f"boards/{book}.jsonl")
    lab = np.array([r["lab"] for r in rows]).reshape(-1)
    sure = np.array([r["sure"] for r in rows]).reshape(-1)
    boards = torch.from_numpy(np.array(stack(book, rows))[:, 64:576, 64:576]).float()
    x = net.tiles(torch.nn.functional.avg_pool2d(boards[:, None], 2)[:, 0])
    # Half what the networks see in a square, half its pixels.
    with torch.no_grad():
        seen = torch.cat([n.hidden(x) for n in net.read(weights)], 1)
    pixels = torch.nn.functional.avg_pool2d(x.reshape(-1, 1, 32, 32), 2).flatten(1)
    pixels = pixels - pixels.mean(1, keepdim=True)
    both = torch.cat([seen / seen.norm(dim=1).mean(), pixels / pixels.norm(dim=1).mean()], 1)
    both = both / both.norm(dim=1, keepdim=True)
    # Squares surely empty are left out of the groups; `label.py empty` checks those.
    at = np.nonzero((lab != 0) | (sure < 0.8))[0]
    a = groups(both[torch.from_numpy(at)], count)
    tally = [np.bincount(lab[at[a == k]], minlength=13) for k in range(count)]
    order = sorted(range(count), key=lambda k: (tally[k].argmax() if tally[k].any() else 99, k))
    rank = {k: i for i, k in enumerate(order)}
    a = np.array([rank[k] for k in a])
    os.makedirs("clusters", exist_ok=True)
    np.savez_compressed(f"clusters/{book}.npz", at=at, group=a, lab=lab)

    squares = boards.reshape(-1, 8, 64, 8, 64).permute(0, 1, 3, 2, 4).reshape(-1, 64, 64)
    squares = squares.numpy().astype(np.uint8)
    down, wide = (count + ACROSS - 1) // ACROSS, SHOWN * 52 + 110
    image = Image.new("L", (ACROSS * wide, down * 54), 255)
    pen, font, chance = ImageDraw.Draw(image), ImageFont.load_default(15), np.random.RandomState(0)
    for k in range(count):
        members = at[a == k]
        if not len(members):
            continue
        left, top = k // down * wide, k % down * 54
        names = np.bincount(lab[members], minlength=13)
        share = f"n{len(members)} {names.max() / len(members):.0%}"
        pen.text((left + 2, top + 4), f"{k}: {LABELS[names.argmax()]}", font=font, fill=0)
        pen.text((left + 2, top + 24), share, font=font, fill=90)
        for j, s in enumerate(chance.permutation(members)[:SHOWN]):
            tile = Image.fromarray(squares[s]).resize((50, 50), Image.LANCZOS)
            image.paste(tile, (left + 84 + j * 52, top + 2))
    image.save(out)


def name(book, names):
    said = dict(n.split(":") for n in names)
    rows, saved = load(f"boards/{book}.jsonl"), np.load(f"clusters/{book}.npz")
    lab = saved["lab"].copy()
    lab[saved["at"]] = -1
    for k in range(saved["group"].max() + 1):
        members = saved["at"][saved["group"] == k]
        tally = np.bincount(saved["lab"][members], minlength=13)
        if str(k) in said:
            lab[members] = -1 if said[str(k)] == "x" else LABELS.index(said[str(k)])
        elif len(members) and tally.max() >= 0.95 * len(members):
            lab[members] = tally.argmax()
    os.makedirs("labels", exist_ok=True)
    boards = lab.reshape(-1, 64).tolist()
    for row, named in zip(rows, boards):
        row["lab"] = named
    with open(f"labels/{book}.json", "w") as f:
        json.dump(rows, f)
    print(book, len(rows), "boards,", int((lab < 0).sum()), "squares left out")


if __name__ == "__main__":
    what, book, *rest = sys.argv[1:]
    if what == "draw":
        draw(book, rest[0], rest[1], int(rest[2]) if len(rest) > 2 else 40)
    else:
        name(book, rest)
