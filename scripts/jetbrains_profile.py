"""Run a local replay check under the bundled PyCharm profiler without a GUI."""
import argparse
import os
import pstats
import socket
import subprocess
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runner", type=Path, required=True)
    parser.add_argument("--snapshot", type=Path, required=True)
    args = parser.parse_args()
    before = set(args.snapshot.parent.glob(f"{args.snapshot.name}*.pstat"))
    env = {**os.environ, "PYCHARM_SNAPSHOT_PATH": str(args.snapshot.resolve())}
    target = Path("tests/test_draft_data.py").resolve()
    with socket.socket() as receiver:
        receiver.bind(("127.0.0.1", 0))
        receiver.listen(1)
        receiver.settimeout(12)
        port = receiver.getsockname()[1]
        command = [sys.executable, str(args.runner.resolve()), "127.0.0.1", str(port), str(target)]
        process = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        try:
            connection, _ = receiver.accept()
            with connection:
                output, _ = process.communicate(timeout=20)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
    sys.stdout.write(output)
    new = set(args.snapshot.parent.glob(f"{args.snapshot.name}*.pstat")) - before
    if len(new) != 1:
        raise RuntimeError("The JetBrains runner did not produce exactly one cProfile snapshot.")
    stats = pstats.Stats(str(new.pop()))
    for (filename, line, name), (_, calls, _, cumulative, _) in stats.stats.items():
        if Path(filename).name == "make_pack.py" and name in ("parse_games", "validated_rows", "draft_slot"):
            print(f"{Path(filename).name}:{line} {name} {calls} calls, {1000 * cumulative:.3f} ms cumulative")
    sys.exit(process.returncode)


if __name__ == "__main__":
    main()
