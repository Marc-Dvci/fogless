"""Verify that the real browser print fits one page and contains the handoff."""
import sys
import re
from pathlib import Path

from pypdf import PdfReader


def main():
    root = Path(sys.argv[1])
    cases = {
        "brief": ("Open Braum", "FlyQuest vetoes Karma", "Renata Glasc", "Renekton", "Wukong", "Aurora", "Yunara"),
        "brief-stress": ("Alternate", "If the series reaches Game 5", "Representative Competition Support",
                         *(f"Championship Reserve Competitor {index:02}" for index in range(1, 21))),
    }
    for label, dimensions in (("a4", (595.3, 841.9)), ("letter", (612, 792))):
        for case, expected_text in cases.items():
            name = f"{case}-{label}.pdf"
            files = list(root.rglob(name))
            if len(files) != 1:
                raise RuntimeError(f"Expected one fresh {name}, found {len(files)}")
            document = PdfReader(files[0])
            if len(document.pages) != 1:
                raise RuntimeError(f"{name} overflowed to {len(document.pages)} pages")
            page = document.pages[0]
            if abs(float(page.mediabox.width) - dimensions[0]) > 2 or abs(float(page.mediabox.height) - dimensions[1]) > 2:
                raise RuntimeError(f"Unexpected {name} paper dimensions: {page.mediabox}")
            text = re.sub(r"\s+", " ", page.extract_text())
            for expected in expected_text:
                if expected not in text:
                    raise RuntimeError(f"{name} missed {expected}")
            print(f"{name}: one page with the required handoff details")


if __name__ == "__main__":
    main()
