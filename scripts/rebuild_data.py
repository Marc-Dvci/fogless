"""Reproduce the public draft data, forecasts and fixed evaluation inputs."""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

from make_pack import REVISION, write

MANIFEST = Path("docs/data-manifest.json")


def build_manifest():
    artifacts = sorted([
        *Path("src/data").glob("*.json"), *Path("tests/fixtures").glob("*.json"),
        *(Path(f"docs/{name}-audit.json") for name in ("data", "tournament", "policy", "edge", "completion")),
    ])
    return {
        "revision": REVISION,
        "featureDictionary": ["league", "team", "patch", "stage", "side", "roleFit"],
        "artifacts": {path.as_posix(): hashlib.sha256(path.read_text(encoding="utf-8").encode("utf-8")).hexdigest()
                      for path in artifacts},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--champions", type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--check-manifest", action="store_true")
    modes.add_argument("--refresh-manifest", action="store_true")
    args = parser.parse_args()
    if args.check_manifest:
        expected = build_manifest()
        saved = json.loads(MANIFEST.read_text(encoding="utf-8"))
        actual = saved.get("artifacts", {})
        changed = sorted(name for name in actual.keys() | expected["artifacts"].keys()
                         if actual.get(name) != expected["artifacts"].get(name))
        if changed or saved != expected:
            parser.exit(1, f"Data manifest mismatch: {', '.join(changed) or 'manifest metadata'}\n")
        print(f"Verified {len(actual)} data artifact checksums.")
        return
    if not args.refresh_manifest:
        if not args.archive or not args.champions:
            parser.error("--archive and --champions are required for a data rebuild")
        steps = [
            ("make_pack.py", "--archive", str(args.archive), "--champions", str(args.champions)),
            ("fit_policy.py",), ("audit_edge.py",), ("audit_completions.py",), ("oracle.py", "--check"),
        ]
        for script, *arguments in steps:
            subprocess.run([sys.executable, f"scripts/{script}", *arguments], check=True)
    write(MANIFEST, build_manifest())


if __name__ == "__main__":
    main()
