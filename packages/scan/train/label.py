"""Labels for a book's diagrams: a network names every square, then a person looks at every piece.

label.py read BOOK WEIGHTS             names every square, drops what is no diagram
label.py show BOOK out.png [row rows]  every piece by class, least sure first; a cell is row,column
label.py fix BOOK row,col[-col]:X ...  X: a class, ? leave the square out, ! drop the whole board
label.py empty BOOK out.png            the least sure empty squares (then fixempty, like fix)
label.py kings BOOK ...                leaves out the kings of boards without exactly one of each

`fix` means the rows of the last `show`. ZOOM=1 draws larger cells, ONLY=KkQq some classes only and
TOP=66 only the least sure of each. `read` starts a book again: fixes made to it are lost."""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python -I leaves it out

from boards import LABELS, load, stack

SHEET = [6, 12, 1, 7, 2, 8, 3, 9, 4, 10, 5, 11, -1]
COLUMNS, CELL = (22, 86) if os.environ.get("ZOOM") else (44, 42)


def save(book, rows):
    os.makedirs("labels", exist_ok=True)
    with open(f"labels/{book}.json", "w") as f:
        json.dump(rows, f)


def read(book, weights):
    import torch
    from torch.nn.functional import avg_pool2d

    import net

    rows = [dict(page=r["page"], quad=r["quad"]) for r in load(f"boards/{book}.jsonl")]
    if os.path.exists(f"cache/{book}.npy"):
        os.remove(f"cache/{book}.npy")
    boards = torch.from_numpy(np.array(stack(book, rows)))
    nets, parts = net.read(weights), []
    with torch.no_grad():
        for i in range(0, len(boards), 64):
            small = avg_pool2d(boards[i : i + 64, None, 64:576, 64:576].float(), 2)[:, 0]
            parts.append(net.together(nets, net.tiles(small)))
    p = torch.cat(parts).view(-1, 64, 13)
    sure, lab = p.max(2)
    keep = []
    for i, row in enumerate(rows):
        # Two kings (or queens) of one colour and none of the other: one was misnamed.
        for x, y in ((1, 7), (7, 1), (2, 8), (8, 2)):
            at = (lab[i] == x).nonzero()[:, 0]
            if len(at) == 2 and not (lab[i] == y).any():
                k = at[(p[i, at, y] / p[i, at, x]).argmax()]
                lab[i, k], sure[i, k] = y, p[i, k, y]
        row["lab"] = lab[i].tolist()
        row["sure"] = [round(v, 3) for v in sure[i].tolist()]
        piece = lab[i] > 0
        if piece.sum() >= 2 and sure[i].mean() > 0.8 and sure[i][piece].mean() > 0.6:
            keep.append(i)
    save(book, [rows[i] for i in keep])
    np.save(f"cache/{book}.npy", boards[keep].numpy())
    print(book, len(rows), "boards, kept", len(keep))


def sheet(book, rows, out, empty, first, count):
    lab = np.array([r["lab"] for r in rows]).reshape(-1)
    sure = np.array([r["sure"] for r in rows]).reshape(-1)
    if empty:
        classes, top = [0], COLUMNS * 12
    else:
        only = os.environ.get("ONLY")
        classes = [LABELS.index(c) for c in only] if only else SHEET
        top = int(os.environ.get("TOP", "99999"))
    lines = []
    for c in classes:
        at = sorted(np.nonzero(lab == c)[0].tolist(), key=lambda i: sure[i])[:top]
        name = LABELS[c] if c >= 0 else "?"
        lines += [(name, at[k : k + COLUMNS]) for k in range(0, len(at), COLUMNS)]
    with open(f"labels/{book}.order", "w") as f:
        json.dump([at for _, at in lines], f)
    lines = lines[first : first + count]
    boards = stack(book, rows)
    image = Image.new("L", (COLUMNS * CELL + 44, len(lines) * CELL + 16), 255)
    draw = ImageDraw.Draw(image)
    large, small = ImageFont.load_default(14), ImageFont.load_default(11)
    for j in range(COLUMNS):
        draw.text((58 + j * CELL, 1), str(j), font=small, fill=0)
    for y, (name, at) in enumerate(lines):
        draw.text((2, 26 + y * CELL), f"{name} {first + y}", font=large, fill=0)
        for x, i in enumerate(at):
            r, s = divmod(i, 64)
            top_, left = 60 + s // 8 * 64, 60 + s % 8 * 64
            tile = Image.fromarray(np.asarray(boards[r, top_ : top_ + 72, left : left + 72]))
            tile = tile.resize((CELL - 2, CELL - 2), Image.LANCZOS)
            image.paste(tile, (44 + x * CELL, 16 + y * CELL))
    image.save(out)
    print(book, len(rows), "boards", len(lines), "rows")


def fix(book, rows, changes):
    with open(f"labels/{book}.order") as f:
        order = json.load(f)
    drop = set()
    for change in changes:
        at, name = change.split(":")
        row, columns = at.split(",")
        low, _, high = columns.partition("-")
        for column in range(int(low), int(high or low) + 1):
            r, s = divmod(order[int(row)][column], 64)
            if name == "!":
                drop.add(r)
            else:
                rows[r]["lab"][s] = -1 if name == "?" else LABELS.index(name)
                rows[r]["sure"][s] = 1.0
    keep = [i for i in range(len(rows)) if i not in drop]
    boards = np.array(stack(book, rows))[keep]
    save(book, [rows[i] for i in keep])
    np.save(f"cache/{book}.npy", boards)
    print(book, "dropped", len(drop))


def kings(book, rows):
    odd = [r for r in rows if r["lab"].count(1) != 1 or r["lab"].count(7) != 1]
    for row in odd:
        row["lab"] = [-1 if v in (1, 7) else v for v in row["lab"]]
    save(book, rows)
    print(book, "boards with odd kings", len(odd))


def labelled(book):
    with open(f"labels/{book}.json") as f:
        return json.load(f)


if __name__ == "__main__":
    what, book, *rest = sys.argv[1:]
    if what == "read":
        read(book, rest[0])
    elif what in ("show", "empty"):
        first, count = (int(rest[1]), int(rest[2])) if len(rest) > 2 else (0, 44)
        sheet(book, labelled(book), rest[0], what == "empty", first, count)
    elif what in ("fix", "fixempty"):
        fix(book, labelled(book), rest)
    elif what == "kings":
        for name in [book, *rest]:
            kings(name, labelled(name))
