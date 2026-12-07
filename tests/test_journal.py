import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "journal.py"


class JournalTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        script = self.root / "scripts/journal.py"
        script.parent.mkdir()
        shutil.copy(SCRIPT, script)
        self.command = [sys.executable, str(script)]
        self.entries = self.root / "docs/journal"

    def invoke(self, mode, data=None, check=True):
        return subprocess.run(self.command + [mode], input=json.dumps(data),
                              text=True, capture_output=True, check=check)

    def queue(self, slug, **extra):
        entry = dict(id=slug, title="Compare signing tasks", status="finding",
                     contributor="Demo team", alternatives="Single-task control",
                     rationale="Record which task issued each URL.",
                     evidence="proof/results.json")
        self.invoke("queue", entry | extra)

    def test_stop_without_a_curated_entry_writes_nothing(self):
        self.invoke("flush", {"transcript_path": "/private/session.json"})
        self.assertFalse(self.entries.exists())

    def test_configured_stop_hooks_work_from_a_nested_directory(self):
        subprocess.run(["git", "init", "-q", str(self.root)], check=True)
        nested = self.root / "work-in-progress"
        nested.mkdir()
        for relative in (".codex/hooks.json", ".claude/settings.json"):
            config = json.loads((SCRIPT.parents[1] / relative).read_text())
            command = config["hooks"]["Stop"][0]["hooks"][0]["command"]
            self.queue("from-" + relative.split("/")[0][1:])
            subprocess.run(command, shell=True, cwd=nested, check=True,
                           env={**os.environ, "CLAUDE_PROJECT_DIR": str(self.root)},
                           input=b'{"hook_event_name":"Stop"}')
        self.assertEqual(sorted(p.stem for p in self.entries.glob("*.md")),
                         ["from-claude", "from-codex"])

    def test_concurrent_hooks_and_producers_preserve_unique_entries(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(self.queue, ["same"] * 4 + ["first", "second", "third"]))
            list(pool.map(lambda _: self.invoke("flush"), range(8)))
        self.invoke("flush")
        self.assertEqual(sorted(p.stem for p in self.entries.glob("*.md")),
                         ["first", "same", "second", "third"])

    def test_conflicting_id_never_overwrites_a_published_summary(self):
        self.queue("stable")
        self.invoke("flush")
        self.queue("stable", title="Changed")
        self.assertNotEqual(self.invoke("flush", check=False).returncode, 0)
        self.assertIn("Compare signing tasks", (self.entries / "stable.md").read_text())

    def test_superseded_decision_keeps_both_rationales(self):
        self.queue("choice", status="decided", agreement="Andrew approved the plan.")
        self.invoke("flush")
        self.queue("new-choice", status="decided", supersedes="choice",
                   agreement="Andrew approved the revision.")
        self.invoke("flush")
        self.assertIn("[choice](choice.md)", (self.entries / "new-choice.md").read_text())
        self.assertIn("Andrew approved", (self.entries / "choice.md").read_text())

    def test_decisions_require_agreement_and_safe_ids(self):
        for changes in [dict(status="decided"), dict(id="../bad"),
                        dict(status="decided", agreement=None), dict(agreement=["Andrew"])]:
            with self.assertRaises(subprocess.CalledProcessError):
                self.queue("bad", **changes)


if __name__ == "__main__":
    unittest.main()
