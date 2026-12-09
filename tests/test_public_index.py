import base64
import html
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://example123.execute-api.us-east-2.amazonaws.com"
START = "2026-01-01T12:00:00Z"
TIMEOUT = "2026-01-01T14:00:00Z"
EXPIRY = "2026-01-04T12:30:00Z"


class PublicSessionIndex(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        for name, body in {
            "gh": 'case "$*" in *"--method PUT"*) cat > "$UPDATE" ;; *) cat "$CURRENT" ;; esac',
            "date": 'echo "$NOW"',
        }.items():
            executable = self.directory / name
            executable.write_text("#!/bin/sh\n" + body + "\n")
            executable.chmod(0o755)
        self.body = "# Live Fargate upload demos\n\nThe public viewing window is closed."

    def command(self, *args, now=START, success=True):
        current = self.directory / "current.json"
        update = self.directory / "update.json"
        update.unlink(missing_ok=True)
        # GitHub returns a base64 string folded across multiple lines.
        current.write_text(json.dumps({"sha": "previous", "content": base64.encodebytes(self.body.encode()).decode()}))
        env = dict(os.environ, PATH=str(self.directory) + ":" + os.environ["PATH"],
                   CURRENT=str(current), UPDATE=str(update), NOW=now)
        result = subprocess.run([ROOT / "infra/publish-session.sh", *args], env=env,
                                capture_output=True, text=True)
        if success:
            self.assertEqual(result.returncode, 0, result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(update.exists())
        if update.exists():
            data = json.loads(update.read_text())
            self.assertEqual((data["branch"], data["sha"]), ("live-fargate", "previous"))
            self.body = base64.b64decode(data["content"]).decode()
        return result.stdout.strip()

    def test_three_day_session_expires_at_exact_utc_deadline(self):
        self.command("reserve", "123-1", TIMEOUT)
        self.command("require-starting", "123-1")
        self.command("open", "123-1", ORIGIN, EXPIRY, now="2026-01-01T12:30:00Z")
        self.assertIn(f"[Before · EvaporateJS]({ORIGIN}/a/evaporate/?scenario=cross)", self.body)
        self.assertIn(f"[After · Sublimate]({ORIGIN}/a/sublimate/?scenario=success)", self.body)
        self.assertIn(f"[Open all upload demos]({ORIGIN}/a/sublimate/gallery/)", self.body)
        self.assertIn(f"[Candidate implementations]({ORIGIN}/a/sublimate/gallery/candidates.html)", self.body)
        self.assertIn(EXPIRY, self.body)
        self.assertEqual(self.command("due", now="2026-01-04T12:29:59Z"), "")
        self.assertEqual(self.command("due", now=EXPIRY), "123-1")
        self.command("require-starting", "123-1", success=False)
        self.command("reserve", "124-1", "2026-01-04T15:00:00Z", now=EXPIRY, success=False)
        self.command("retire", "123-1", now=EXPIRY)
        self.assertNotIn(ORIGIN, self.body)
        self.assertEqual(self.command("due", now=EXPIRY), "123-1")
        self.command("close", "123-1", now=EXPIRY)
        self.assertIn("closed", self.body)
        self.assertEqual(self.command("due", now=EXPIRY), "")

    def test_refresh_requires_the_original_open_session(self):
        self.command("require-open", "123-1", success=False)
        self.command("reserve", "123-1", TIMEOUT)
        self.command("require-open", "123-1", success=False)
        self.command("open", "123-1", ORIGIN, EXPIRY)
        self.assertEqual(self.command("require-open", "123-1"), EXPIRY)
        self.command("require-open", "124-1", success=False)
        self.command("require-open", "123-1", now=EXPIRY, success=False)
        self.command("retire", "123-1")
        self.command("require-open", "123-1", success=False)

    def test_candidate_merge_only_refreshes_an_open_session(self):
        self.assertEqual(self.command("open-run"), "")
        self.command("reserve", "123-1", TIMEOUT)
        self.assertEqual(self.command("open-run"), "")
        self.command("open", "123-1", ORIGIN, EXPIRY)
        self.assertEqual(self.command("open-run"), "123-1")
        self.assertEqual(self.command("open-run", now=EXPIRY), "")
        self.command("retire", "123-1")
        self.assertEqual(self.command("open-run"), "")

    def test_refresh_links_keeps_the_verified_origin_deadline_and_owner(self):
        self.command("reserve", "123-1", TIMEOUT)
        self.command("refresh-links", "123-1", ORIGIN, success=False)
        self.command("open", "123-1", ORIGIN, EXPIRY)
        first = self.body.splitlines()[0]
        self.command("refresh-links", "124-1", ORIGIN, success=False)
        self.command("refresh-links", "123-1", ORIGIN.replace("example123", "unrelated"), success=False)
        self.command("refresh-links", "123-1", ORIGIN)
        self.assertEqual(self.body.splitlines()[0], first)
        catalog = json.loads((ROOT / "demos/sublimate/implementations/catalog.json").read_text())
        for candidate in catalog:
            url = f"{ORIGIN}/a/sublimate/?scenario=success&implementation={candidate['id']}"
            self.assertIn(f"[After · {candidate['label']}]({url})", html.unescape(self.body))
        self.command("refresh-links", "123-1", ORIGIN, now=EXPIRY, success=False)

    def test_startup_timeout_and_failed_cleanup_retain_reservation(self):
        self.command("reserve", "123-1", TIMEOUT)
        self.command("reserve", "456-1", TIMEOUT, success=False)
        self.command("require-starting", "456-1", success=False)
        self.command("open", "456-1", ORIGIN, EXPIRY, success=False)
        self.assertEqual(self.command("due"), "")
        self.assertEqual(self.command("due", now=TIMEOUT), "123-1")
        self.command("open", "123-1", ORIGIN, EXPIRY, now=TIMEOUT, success=False)
        self.command("retire", "123-1")
        self.assertEqual(self.command("due"), "123-1")
        self.command("reserve", "456-1", TIMEOUT, success=False)
        self.command("close", "123-1")
        self.command("reserve", "456-1", TIMEOUT)
        active = self.body
        self.command("close", "123-1")
        self.command("retire", "123-1")
        self.assertEqual(self.body, active)

    def test_open_rejects_expired_deadline_or_non_aws_origin(self):
        self.command("reserve", "123-1", TIMEOUT)
        self.command("open", "123-1", ORIGIN, START, success=False)
        self.command("open", "123-1", "https://example.com", EXPIRY, success=False)
        self.command("open", "123-1", ORIGIN, "2026-01-04 12:30 UTC", success=False)

    def test_existing_one_hour_marker_can_be_swept(self):
        self.body = "<!-- public-fargate:100-2 -->\n# Live Fargate upload demos\n\n" \
                    "**Viewing window ends around 2026-01-01 13:00 UTC.**"
        self.command("reserve", "123-1", TIMEOUT, success=False)
        self.assertEqual(self.command("due"), "")
        self.assertEqual(self.command("due", now="2026-01-01T13:00:00Z"), "100-2")
        self.command("retire", "100-2")
        self.assertEqual(self.command("due"), "100-2")
        self.command("close", "100-2")
        self.assertIn("closed", self.body)

    def test_unknown_marker_blocks_new_provisioning(self):
        self.body = "<!-- public-fargate:broken -->\n# Live Fargate upload demos"
        self.command("reserve", "123-1", TIMEOUT, success=False)
