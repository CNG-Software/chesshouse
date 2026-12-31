"""Mined diagrams as straight, enlarged boards: 8x8 squares of 64 pixels with a margin of one
square all round (640x640), so that training can move the crop about."""

import json
import os

import numpy as np
from PIL import Image

LABELS = "1KQRBNPkqrbnp"
MARGIN = 64
FULL = 640


def cells(placement):
    text = "".join("1" * int(c) if c.isdigit() else c for c in placement.replace("/", ""))
    return [LABELS.index(c) for c in text]


def homography(quad):
    a, b = [], []
    near, far = MARGIN, FULL - MARGIN
    for (u, v), (x, y) in zip([(near, near), (far, near), (far, far), (near, far)], quad):
        a += [[u, v, 1, 0, 0, 0, -x * u, -x * v], [0, 0, 0, u, v, 1, -y * u, -y * v]]
        b += [x, y]
    return np.linalg.solve(np.array(a, float), np.array(b, float))


def straight(image, quad):
    side = max(abs(quad[1][0] - quad[0][0]), abs(quad[2][1] - quad[1][1]))
    k = side / 512
    if k > 1.4:  # average, don't skip, when the scan is larger
        image = image.resize((round(image.width / k), round(image.height / k)), Image.LANCZOS)
        quad = [(x / k, y / k) for x, y in quad]
    # PIL maps pixel centres, as the shipped finder does.
    warped = image.transform(
        (FULL, FULL),
        Image.PERSPECTIVE,
        tuple(homography(quad)),
        Image.BICUBIC,
        fillcolor=255,
    )
    return np.asarray(warped, dtype=np.uint8)


def turned(values):
    """The squares after the first corner has moved on a quarter: new (r, c) = old (7 - c, r)."""
    return [values[(7 - s % 8) * 8 + s // 8] for s in range(64)]


def load(path):
    """mine.ts's lines, in page order, each board the way it is printed (not turned to White)."""
    out = []
    with open(path) as f:
        rows = [json.loads(line) for line in f]
    for row in rows:
        lab, sure = cells(row["placement"]), row["sure"]
        if row["fromBlack"]:
            lab, sure = lab[::-1], sure[::-1]
        quad = [(p["x"], p["y"]) for p in row["corners"]]
        while min(range(4), key=lambda i: quad[i][0] + quad[i][1]) != 0:
            quad = quad[1:] + quad[:1]
            lab, sure = turned(lab), turned(sure)
        out.append(dict(page=row["page"], quad=quad, lab=lab, sure=sure))
    page = lambda o: int(o["page"].split("/")[-1][:-4])
    out.sort(key=lambda o: (page(o), o["quad"][0][1], o["quad"][0][0]))
    return out


def stack(book, rows):
    """Every board of a book, warped once and kept in cache/."""
    path = f"cache/{book}.npy"
    if not os.path.exists(path) or len(np.load(path, mmap_mode="r")) != len(rows):
        os.makedirs("cache", exist_ok=True)
        np.save(path, np.stack([straight(Image.open(r["page"]), r["quad"]) for r in rows]))
    return np.load(path, mmap_mode="r")
