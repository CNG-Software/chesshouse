"""Fetches scanned books from archive.org, one file a book and one book at a time, and writes their
pages as grey JPEGs no wider than 1600 pixels: fetch.py id ...  -> books/<id>/pages/<n>.jpg

Only public-domain books. Never one of the test books (README)."""

import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import zipfile

from PIL import Image

AGENT = {"User-Agent": "generic-client"}
WIDEST = 1600


def ask(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=120)


def fetch(book):
    home = os.path.join("books", book)
    pages = os.path.join(home, "pages")
    if os.path.exists(home + "/done"):
        return
    os.makedirs(pages, exist_ok=True)
    meta = json.load(ask("https://archive.org/metadata/" + book))
    names = [f["name"] for f in meta["files"] if f["name"].endswith("_jp2.zip")]
    name = urllib.parse.quote(min(names, key=len))
    packed = os.path.join(home, "book.zip")
    with ask(f"https://archive.org/download/{book}/{name}") as r, open(packed, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    count = 0
    with zipfile.ZipFile(packed) as z:
        # Read from the archive in memory: nothing in it is ever unpacked to a path it chose.
        for entry in sorted(n for n in z.namelist() if n.lower().endswith((".jp2", ".jpg"))):
            image = Image.open(io.BytesIO(z.read(entry))).convert("L")
            if image.width > WIDEST:
                size = (WIDEST, round(image.height * WIDEST / image.width))
                image = image.resize(size, Image.LANCZOS)
            image.save(f"{pages}/{count}.jpg", quality=90)
            count += 1
    os.remove(packed)
    with open(home + "/done", "w") as f:
        f.write(str(count))
    print(book, meta["metadata"].get("date"), count, "pages", flush=True)


for book in sys.argv[1:]:
    try:
        fetch(book)
    except Exception as error:
        print(book, "failed", repr(error), flush=True)
    time.sleep(2)
