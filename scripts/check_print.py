"""Verify that the real browser print fits one page and contains the handoff."""
import sys
from pathlib import Path

from pypdf import PdfReader


def main():
    root = Path(sys.argv[1])
    for label, dimensions in (("a4", (595.3, 841.9)), ("letter", (612, 792))):
        files = list(root.rglob(f"brief-{label}.pdf"))
        if len(files) != 1:
            raise RuntimeError(f"Expected one fresh {label} PDF, found {len(files)}")
        document = PdfReader(files[0])
        if len(document.pages) != 1:
            raise RuntimeError(f"{label} overflowed to {len(document.pages)} pages")
        page = document.pages[0]
        if abs(float(page.mediabox.width) - dimensions[0]) > 2 or abs(float(page.mediabox.height) - dimensions[1]) > 2:
            raise RuntimeError(f"Unexpected {label} paper dimensions: {page.mediabox}")
        text = page.extract_text()
        for expected in ("Open Braum", "FlyQuest vetoes Karma", "Renata Glasc", "Renekton", "Wukong", "Aurora", "Yunara"):
            if expected not in text:
                raise RuntimeError(f"{label} missed {expected}")
        print(f"{label.upper()}: one page with the opener, trigger, five roles and reserve")


if __name__ == "__main__":
    main()
