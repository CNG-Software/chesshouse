# Training the tile network

`../model/tiles.bin` names the piece on each square of a flattened board. The two networks it began
with come from [fenshot](https://github.com/scoriiu/fenshot) 0.1.8 (MIT). They read modern print and
screenshots well and old books badly. The scripts here teach one of them old print, using scans of
public-domain books, and hold it to the original answers on everything else. The result is one
network instead of two.

No images or labels live here. The labels were made by hand (below), so rerunning the training needs
the label files or the same looking work again. The owner's copy, with the weights in full precision
(`tiles-new.pt`), is in the git-ignored `.cache/scan-training/`: back it up, a fresh clone lacks it.

## Sources

Scans from archive.org, all printed before 1929. Boards are the diagrams kept after checking.

Trained on (2,073 boards):

| archive.org id                  | Book                                                   | Printed | Boards |
| ------------------------------- | ------------------------------------------------------ | ------- | ------ |
| `artofchess00maso`              | Mason, The Art of Chess                                | 1913    | 319    |
| `principlesofches00masoiala`    | Mason, The Principles of Chess                         | 1894    | 114    |
| `bwb_KP-645-451`                | Mason, Social Chess                                    | 1900    | 132    |
| `internationalche00lask`        | The International Chess Congress, St. Petersburg, 1909 | 1910    | 129    |
| `chessopeningsanc00freerich`    | Freeborough and Ranken, Chess Openings                 | [1905?] | 98     |
| `chesslyricscolle00mack`        | Mackenzie, Chess Lyrics                                | 1905    | 354    |
| `morphysgamesofch00morpiala`    | Morphy's Games of Chess                                | 1898    | 257    |
| `chesssparksorsho00elliiala`    | Ellis, Chess Sparks                                    | 1895    | 189    |
| `onehundredchessp00peariala`    | Pearson, One Hundred Chess Problems                    | 1883    | 105    |
| `cu31924029919606`              | Devidé, A Memorial to William Steinitz                 | 1901    | 33     |
| `LarobokISchackForNyborjare`    | Collijn, Lärobok i schack för nybörjare                | 1920    | 80     |
| `salvioli-giuoco-degli-scacchi` | Salvioli, Il giuoco degli scacchi                      | 1913    | 226    |
| `bub_gb_zhNZAAAAYAAJ`           | Lange, Das Schachspiel                                 | 1918    | 37     |

Held out, to choose between runs (438 boards):

| archive.org id             | Book                               | Printed | Boards |
| -------------------------- | ---------------------------------- | ------- | ------ |
| `cu31924029919820`         | The Hastings Chess Tournament 1895 | 1896    | 172    |
| `diehypermodernes00tart_0` | Tartakower, Die hypermoderne ...   | 1924    | 65     |
| `knightsbishops00whit`     | White, Knights and Bishops         | 1909    | 101    |
| `chessstrategicsi00youn`   | Young, Chess Strategetics          | 1900    | 100    |

The modern boards are drawn from the app's own piece sets (`apps/web/public/pieces`, each with its
`LICENSE`).

**Never train on the test books**, in any edition: Capablanca, _Chess Fundamentals_
(`chessfundamental00capa`); Znosko-Borovsky, _The Middle Game in Chess_
(`middlegameinches00znos`); Emanuel Lasker, _Common Sense in Chess_ (`commonsenseinche00laskrich`);
Edward Lasker, _Chess Strategy_ (`chessstrategy00lask`); Steinitz, _The Modern Chess Instructor_
(`modernchessinstr00steirich`). Their 30 labelled diagrams, some of them in `fixtures/scan`, are the
final measure. Also never use modern books, other sites' piece images, or fenshot's newer models
(their licence is non-commercial).

## Running it

Python 3.11 or later with `torch`, `numpy`, `pillow` and, for `convert.py`, `onnx`. Run everything
from a work folder outside the repo; the scripts write `books/`, `boards/`, `labels/`, `cache/` and
`clusters/` there. The downloads are untrusted files, so run Python with `-I`.

```sh
T=/path/to/packages/scan/train
mkdir -p meta boards

# The starting point: fenshot 0.1.8's two networks, and our piece sets.
python -I $T/convert.py tiles.bin chess-tiles-v2.onnx chess-tiles-print-v1.onnx
node $T/pieces.mjs /path/to/apps/web/public/pieces pieces.bin \
    celtic chessnut classic fantasy spatial totoy

# A book: fetch it, find its diagrams, name their squares, then look at every piece.
python -I $T/fetch.py BOOK
python -I $T/spots.py meta/BOOK.jsonl books/BOOK/pages/*.jpg
tsx $T/mine.ts meta/BOOK.jsonl boards/BOOK.jsonl 0/1
python -I $T/label.py read BOOK tiles.bin
python -I $T/label.py show BOOK sheet.png
python -I $T/label.py fix BOOK 12,3:q 0,7:?

# The shipped weights (about 17 minutes on an M3 Pro).
VAL=cu31924029919820:diehypermodernes00tart_0:knightsbishops00whit:chessstrategicsi00youn \
    SETS=012345 NODD=24 STEPS=3000 python -I $T/train.py tiles-new.bin
python -I $T/score.py BOOK:BOOK tiles.bin tiles-new.bin
python -I $T/probe.py tiles-new.pt /path/to/fixtures/scan/network.json network-new.json
```

`mine.ts` and `pieces.mjs` need `sharp`; set `SHARP` to its folder if it isn't found. In a typeface
the network can't read yet, `cluster.py` groups squares by looks so whole groups can be named at
once. A short training run on the books labelled so far then makes the next book quicker to label.
Such helper networks were never used as a starting point for the shipped one.

## What was measured

Through the whole reader (find, flatten, read), December 2026:

|                                                    | Two original networks | This network   |
| -------------------------------------------------- | --------------------- | -------------- |
| 30 test diagrams, exact (0, 90, 180, 270 degrees)  | 15, 14, 14, 14        | 28, 29, 28, 28 |
| Squares wrong on them                              | 34, 36, 32, 33        | 2, 1, 2, 2     |
| Boards wrong with no warning                       | 0                     | 0              |
| Held-out books, exact                              | 302 of 438            | 428 of 438     |
| Held-out boards wrong with no warning              | 0                     | 0              |
| 10 screenshots, each at four turns, plus one blank | all right             | all right      |
| 216 drawn modern pages                             | 216                   | 216            |
| Time a picture                                     | 0.77 s                | 0.50 s         |

- **What holds the old knowledge** seems to be the third kind of training board: our pieces bent,
  mirrored and re-toned until they look like no set we have, with the original networks' answers as
  the only teacher. Without it the network misread 2-4 squares of Lichess's Horsey set; with 8 such
  boards a batch, up to 1; with 24, none. (The last run also had four more books and all six of our
  piece sets, so the credit isn't the bent pieces' alone.) Horsey still has one square marked for
  checking at three of the four turns, though it is read right; the original networks marked it at
  one.
- **What still fails**: a piece drawn in pencil on an empty square, a black queen so faint that she
  looks white, and boards printed with most dark squares left white (the finder's fault, not the
  network's). A typeface unlike any above is still the likeliest thing to go wrong: before _Social
  Chess_ and _Chess Sparks_ were trained on, a network taught on the other books misread at least
  one square on 54 of 132 and 39 of 189 of their boards.
