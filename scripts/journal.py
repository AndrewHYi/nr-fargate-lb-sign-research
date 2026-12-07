"""Queue curated design notes and atomically publish them at the end of a turn."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
QUEUE = ROOT / ".journal-queue"
JOURNAL = ROOT / "docs/journal"
FIELDS = ("id", "title", "status", "contributor", "alternatives", "rationale", "evidence")


def valid_id(value):
    return isinstance(value, str) and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,95}", value)


def validate(entry):
    if not isinstance(entry, dict) or set(entry) - set(FIELDS + ("agreement", "supersedes")):
        raise ValueError("Unexpected journal fields")
    if not all(isinstance(entry.get(k), str) and 0 < len(entry[k].strip()) <= 2000 for k in FIELDS):
        raise ValueError("Each required field needs a short public summary")
    if not valid_id(entry["id"]) or entry["status"] not in {"idea", "finding", "decided"}:
        raise ValueError("Invalid entry ID or status")
    if "agreement" in entry and not (isinstance(entry["agreement"], str) and
                                     0 < len(entry["agreement"].strip()) <= 2000):
        raise ValueError("Agreement must be a short public summary")
    if entry["status"] == "decided" and "agreement" not in entry:
        raise ValueError("Record who agreed to the decision")
    if "supersedes" in entry and (not valid_id(entry["supersedes"]) or entry["status"] != "decided"
                                  or entry["supersedes"] == entry["id"]):
        raise ValueError("Only a new agreed decision may supersede an earlier decision")


def put_once(target, content):
    if target.exists():
        if target.read_text() != content:
            raise ValueError(f"Different content already exists for {target.name}")
        return
    with tempfile.NamedTemporaryFile(mode="w", dir=target.parent, delete=False) as tmp:
        tmp.write(content)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, target)


def render(entry):
    lines = ["# " + entry["title"], "", "Contributor: " + entry["contributor"],
             "", "Status: " + entry["status"]]
    for key in ("alternatives", "rationale", "evidence", "agreement"):
        if key in entry:
            lines.extend(["", "## " + key.capitalize(), "", entry[key]])
    if "supersedes" in entry:
        previous = entry["supersedes"]
        if not (JOURNAL / (previous + ".md")).is_file():
            raise ValueError("Flush the earlier decision before queuing a replacement")
        lines.extend(["", f"Supersedes [{previous}]({previous}.md)."])
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("queue", "flush"))
    mode = parser.parse_args().mode
    if mode == "flush" and not QUEUE.is_dir():
        return
    QUEUE.mkdir(exist_ok=True)
    with (QUEUE / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if mode == "queue":
            entry = json.load(sys.stdin)
            validate(entry)
            put_once(QUEUE / (entry["id"] + ".json"), json.dumps(entry, sort_keys=True))
        else:
            for pending in sorted(QUEUE.glob("*.json")):
                entry = json.loads(pending.read_text())
                validate(entry)
                content = render(entry)
                JOURNAL.mkdir(parents=True, exist_ok=True)
                put_once(JOURNAL / (entry["id"] + ".md"), content)
                pending.unlink()


if __name__ == "__main__":
    main()
