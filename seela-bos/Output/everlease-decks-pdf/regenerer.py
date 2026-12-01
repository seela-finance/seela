#!/usr/bin/env python3
"""Regénère un PDF par verticale à partir des sources des deux decks everlease.

Usage : python3 regenerer.py   (depuis n'importe où ; Google Chrome requis)
Sources : ../everlease-deck-distributeurs/project et ../everlease-deck-clients/project
Images  : ../everlease-deck-distributeurs/images (les identifiants d'assets des
          artefacts Slides sont mappés ci-dessous vers les fichiers locaux).
"""
import json, pathlib, subprocess, tempfile

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "pdf"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
IMAGES = HERE.parent / "everlease-deck-distributeurs" / "images"

BLOBS = {
    # deck distributeurs
    "0b5d6a5cc2a0bc7c8e617cd38c3408d6": "chr.jpg",
    "c420cf9409025a8b2d21ef1b95feab12": "boulangerie.jpg",
    "d7639d6cdfb9f4ae748d8d4076c858fb": "sport.jpg",
    "582947f745ece137fb02b43b1e96e8cb": "industrie.jpg",
    "7c52622d685b4a0e9569c5344ae021f4": "it.jpg",
    # deck clients
    "64f4a931acc9effad13fdf077d8dea5c": "chr.jpg",
    "f27bcc4d96702dc6f336aa4ac3aa6bf1": "boulangerie.jpg",
    "fb2f00cf1bf2b5c888427d36ab1051a9": "sport.jpg",
    "d7d648a2fbf001bf7c12d91fac197fc3": "industrie.jpg",
}
NAMES = {"gen": "generaliste", "chr": "chr", "boul": "boulangerie",
         "sport": "sport-bien-etre-esthetique", "ind": "industrie-atelier", "it": "it-bureautique"}

PRINT_CSS = """* { margin: 0 }
@page { size: 1920px 1080px; margin: 0 }
html, body { background: #f2f3f4 }
body { font: 32px/1.2 sans-serif }
body > section { width: 1920px; height: 1080px; overflow: hidden; box-sizing: border-box; position: relative; break-after: page }
body > section:last-child { break-after: auto }
aside { display: none !important }
h1 { font-size: 96px; font-weight: 600 } h2 { font-size: 64px; font-weight: 600 } h3 { font-size: 44px; font-weight: 600 }
p, li, h1, h2, h3 { overflow-wrap: break-word; text-wrap: pretty }
x-shape, x-icon { display: block } x-shape[kind=ellipse] { border-radius: 50% }
.reveal { animation: none !important; opacity: 1 !important }
svg animate, svg animateTransform { display: none }
"""


def main():
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = pathlib.Path(tmp)
        for folder, label in [("everlease-deck-distributeurs", "distributeurs"), ("everlease-deck-clients", "clients")]:
            root = HERE.parent / folder / "project"
            deck = json.loads((root / "deck.json").read_text())
            links = "".join(f'<link rel="stylesheet" href="{f["href"]}">' for f in deck["faces"].values())
            deck_css = (root / "deck.css").read_text()
            for key in deck["sections"]:
                ids = [i for i in deck["order"] if i.startswith(key + "-")]
                slides = "\n".join((root / "slides" / f"{i}.html").read_text() for i in ids)
                for blob, img in BLOBS.items():
                    slides = slides.replace(f'src="/_blob/{blob}"', f'src="file://{IMAGES / img}"')
                html = f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>everlease</title>{links}<style>{deck_css}</style><style>{PRINT_CSS}</style></head><body>{slides}</body></html>'
                page = tmp / f"{label}-{key}.html"
                page.write_text(html)
                pdf = OUT / f"everlease-{label}-{NAMES[key]}.pdf"
                subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                                "--virtual-time-budget=8000", "--run-all-compositor-stages-before-draw",
                                f"--print-to-pdf={pdf}", f"file://{page}"],
                               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                print("ok", pdf.name)


if __name__ == "__main__":
    main()
