import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
ACCOUNT = "111122223333"
ISSUER = "arn:aws:iam::" + ACCOUNT + ":oidc-provider/token.actions.githubusercontent.com"
ROLE = "arn:aws:iam::" + ACCOUNT + ":role/SublimateProofGitHubActions"
POLICY = "arn:aws:iam::" + ACCOUNT + ":policy/ApprovedProof"


class SandboxSetup(unittest.TestCase):
    def run_setup(self, policy=POLICY, has_provider=True, audience="sts.amazonaws.com"):
        with tempfile.TemporaryDirectory() as directory:
            tmp = Path(directory)
            for name, commands in {
                "aws": """
case "$1 $2" in
  'sts get-caller-identity') echo "$ACCOUNT" ;;
  'iam get-policy'|'iam create-open-id-connect-provider'|'cloudformation deploy') ;;
  'iam list-open-id-connect-providers') echo "$PROVIDERS" ;;
  'iam get-open-id-connect-provider') echo "$AUDIENCE" ;;
  'cloudformation describe-stacks') echo "$ROLE" ;;
  *) exit 5 ;;
esac""",
                "gh": """
case "$1" in
  api) echo '{"permissions":{"admin":true}}' ;;
  variable) ;;
  *) exit 5 ;;
esac"""
            }.items():
                executable = tmp / name
                executable.write_text('#!/bin/sh\necho "$*" >> "$LOG"\n' + commands)
                executable.chmod(0o755)
            log = tmp / "calls"
            env = dict(os.environ, PATH=directory + ":" + os.environ["PATH"],
                       ACCOUNT=ACCOUNT, PROVIDERS='{"OpenIDConnectProviderList":[' +
                       ('{"Arn":"' + ISSUER + '"}' if has_provider else "") + ']}',
                       AUDIENCE='{"ClientIDList":["' + audience + '"]}', LOG=str(log),
                       ROLE=ROLE, AWS_REGION="us-east-2")
            result = subprocess.run([ROOT / "infra/connect-sandbox.sh", policy], env=env,
                                    capture_output=True, text=True)
            return result.returncode, log.read_text()

    def test_creates_missing_provider_and_connects_stack_outputs(self):
        status, calls = self.run_setup(has_provider=False)
        self.assertEqual(status, 0)
        self.assertIn("iam create-open-id-connect-provider", calls)
        self.assertIn("DeploymentPolicyArn=" + POLICY, calls)
        self.assertIn("variable set AWS_PROOF_ROLE_ARN --repo AndrewHYi/nr-fargate-lb-sign-research --body " + ROLE, calls)

    def test_existing_provider_is_reused(self):
        status, calls = self.run_setup()
        self.assertEqual(status, 0)
        self.assertNotIn("create-open-id-connect-provider", calls)

    def test_mismatched_account_and_incompatible_provider_stop_before_role_creation(self):
        for args in [dict(policy=POLICY.replace(ACCOUNT, "000000000000")), dict(audience="another-service")]:
            status, calls = self.run_setup(**args)
            self.assertNotEqual(status, 0)
            self.assertNotIn("cloudformation deploy", calls)
            self.assertNotIn("variable set", calls)
