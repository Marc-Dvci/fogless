"""Reproduce the public draft data, forecasts and fixed evaluation inputs."""
import argparse
import hashlib
import subprocess
import sys
from pathlib import Path

from make_pack import REVISION, write


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--champions", required=True, type=Path)
    args = parser.parse_args()
    steps = [
        ("make_pack.py", "--archive", str(args.archive), "--champions", str(args.champions)),
        ("fit_policy.py",), ("audit_edge.py",), ("audit_completions.py",), ("oracle.py", "--check"),
    ]
    for script, *arguments in steps:
        subprocess.run([sys.executable, f"scripts/{script}", *arguments], check=True)
    artifacts = sorted([
        *Path("src/data").glob("*.json"), *Path("tests/fixtures").glob("*.json"),
        *(Path(f"docs/{name}-audit.json") for name in ("data", "tournament", "policy", "edge", "completion")),
    ])
    write(Path("docs/data-manifest.json"), {
        "revision": REVISION,
        "featureDictionary": ["league", "team", "patch", "stage", "side", "roleFit"],
        "artifacts": {path.as_posix(): hashlib.sha256(path.read_text(encoding="utf-8").encode("utf-8")).hexdigest()
                      for path in artifacts},
    })


if __name__ == "__main__":
    main()
