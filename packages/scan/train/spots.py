"""Where a page may hold a diagram: a checkerboard slid over a small copy of the page at every
size. spots.py OUT.jsonl page.jpg ...  (one line a page that has any; mine.ts then looks closely)"""

import json
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image

WIDTH = 256
WORKERS = 4


def pattern(side):
    n = int(round(side))
    yy, xx = np.mgrid[0:n, 0:n]
    column = np.floor((xx + 0.5) / side * 8).astype(int).clip(0, 7)
    row = np.floor((yy + 0.5) / side * 8).astype(int).clip(0, 7)
    board = np.where((row + column) % 2 == 0, 1.0, -1.0)
    return board - board.mean()


def sums(a):
    return np.pad(a, ((1, 0), (1, 0))).cumsum(0).cumsum(1)


def look(path):
    image = Image.open(path).convert("L")
    k = image.width / WIDTH
    size = (WIDTH, round(image.height / k))
    g = np.asarray(image.resize(size, Image.BOX), dtype=np.float64)
    height = g.shape[0]
    shape = (height * 2, WIDTH * 2)
    spectrum = np.fft.rfft2(g, shape)
    total, squares = sums(g), sums(g * g)
    hits = []
    side = WIDTH * 0.92
    while side > WIDTH * 0.2:
        n = int(round(side))
        if n < height:
            p = pattern(side)
            match = np.fft.irfft2(spectrum * np.conj(np.fft.rfft2(p, shape)), shape)
            match = match[: height - n + 1, : WIDTH - n + 1]
            box = lambda a: a[n:, n:] - a[:-n, n:] - a[n:, :-n] + a[:-n, :-n]
            spread = np.maximum(box(squares) - box(total) ** 2 / n**2, n * n * 16)
            score = np.abs(match) / np.sqrt(spread * (p * p).sum())
            for _ in range(6):
                y, x = np.unravel_index(score.argmax(), score.shape)
                if score[y, x] < 0.33:
                    break
                hits.append((float(score[y, x]), int(x), int(y), n))
                r = n // 2
                score[max(0, y - r) : y + r, max(0, x - r) : x + r] = 0
        side *= 0.96
    hits.sort(reverse=True)
    keep = []
    for s, x, y, n in hits:
        apart = lambda a, b, m, o: abs(a + n / 2 - b - m / 2) > o * max(n, m)
        if all(apart(x, a, m, 0.6) or apart(y, b, m, 0.6) for _, a, b, m in keep):
            keep.append((s, x, y, n))
    big = lambda v: round(v * k, 1)
    return path, [[big(x), big(y), big(n), round(s, 3)] for s, x, y, n in keep]


if __name__ == "__main__":
    with Pool(WORKERS) as pool, open(sys.argv[1], "w") as f:
        for path, spots in pool.imap(look, sys.argv[2:], chunksize=8):
            if spots:
                f.write(json.dumps({"page": path, "spots": spots}) + "\n")
