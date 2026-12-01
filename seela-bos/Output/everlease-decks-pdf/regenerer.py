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
    "13713c5257fc19a231b67b3d0e26f72c": "chr.jpg",
    "96a678255b38309dc0ccfa54bdd4f54c": "boulangerie.jpg",
    "42ec14becc277f877a00a32a3ddd7439": "sport.jpg",
    "9607dcb4ee639027fe501d6376858c20": "industrie.jpg",
    "aab292255ec45429e4c5e874980bea51": "it.jpg",
    # deck clients
    "24df87ad2ae1f5390b335afa40939577": "chr.jpg",
    "4c5406f2191b52c031effbb16de608d1": "boulangerie.jpg",
    "ff028d2e3c09fef2165fc074a61a5d51": "sport.jpg",
    "84bdfb6dff24da41b4d76dac63e196b7": "industrie.jpg",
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
