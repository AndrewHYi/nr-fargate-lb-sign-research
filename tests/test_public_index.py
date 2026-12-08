import base64
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://example123.execute-api.us-east-2.amazonaws.com"


class PublicSessionIndex(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        for name, body in {
            "gh": 'case "$*" in *"--method PUT"*) cat > "$UPDATE" ;; *) cat "$CURRENT" ;; esac',
            "date": 'echo "2026-01-01 12:00 UTC"',
        }.items():
            executable = self.directory / name
            executable.write_text("#!/bin/sh\n" + body + "\n")
            executable.chmod(0o755)

    def publish(self, previous, *args):
        current = self.directory / "current.json"
        update = self.directory / "update.json"
        update.unlink(missing_ok=True)
        # GitHub returns a base64 string folded across multiple lines.
        current.write_text(json.dumps({"sha": "previous", "content": base64.encodebytes(previous.encode()).decode()}))
        env = dict(os.environ, PATH=str(self.directory) + ":" + os.environ["PATH"],
                   CURRENT=str(current), UPDATE=str(update))
        subprocess.run([ROOT / "infra/publish-session.sh", *args], env=env, check=True)
        if update.exists():
            data = json.loads(update.read_text())
            self.assertEqual((data["branch"], data["sha"]), ("live-fargate", "previous"))
            return base64.b64decode(data["content"]).decode()

    def test_only_the_matching_run_can_close_a_verified_session(self):
        active = self.publish("Offline", "open", "123-1", ORIGIN)
        self.assertIn(ORIGIN + "/a/evaporate/?scenario=cross", active)
        self.assertIn(ORIGIN + "/a/sublimate/?scenario=success", active)
        self.assertIn("12:00 UTC", active)
        self.assertIsNone(self.publish(active, "close", "122-2"))
        closed = self.publish(active, "close", "123-1")
        self.assertIn("closed", closed)
        self.assertNotIn(ORIGIN, closed)
        self.assertIsNone(self.publish(closed, "close", "123-1"))
