import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class ExpiryRule(unittest.TestCase):
    def arm(self, hours, target="sp-42-1-expiry"):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            aws = directory / "aws"
            aws.write_text("""#!/bin/sh
case "$2" in
  list-targets-by-rule) echo "arn:aws:lambda:us-east-2:123456789012:function:$TARGET";;
  put-rule) echo "$6" > "$STATE";;
  describe-rule) jq -nc --arg cron "$(cat "$STATE")" '{State:"ENABLED",ScheduleExpression:$cron}';;
  *) exit 9;;
esac
""")
            aws.chmod(0o755)
            deadline = datetime.now(timezone.utc).replace(second=14, microsecond=0) + timedelta(hours=hours)
            env = dict(os.environ, PATH=temp + ":" + os.environ["PATH"], AWS_REGION="us-east-2",
                       TARGET=target, STATE=str(directory / "state"))
            result = subprocess.run([ROOT / "infra/arm-expiry.sh", "42-1", deadline.strftime("%Y-%m-%dT%H:%M:%SZ")],
                                    env=env, capture_output=True, text=True)
            written = Path(env["STATE"])
            return result.returncode, written.read_text().strip() if written.exists() else None, deadline

    def test_rule_matches_the_deadline_rounded_up_to_a_minute(self):
        status, cron, deadline = self.arm(72)
        self.assertEqual(status, 0)
        self.assertEqual(cron, (deadline + timedelta(seconds=59)).strftime("cron(%M %H %d %m ? %Y)"))

    def test_invalid_deadlines_and_foreign_targets_cannot_rearm_the_timer(self):
        for hours, target in [(-1, "sp-42-1-expiry"), (73, "sp-42-1-expiry"), (1, "sp-41-1-expiry")]:
            status, cron, _ = self.arm(hours, target)
            self.assertNotEqual(status, 0)
            self.assertIsNone(cron)
