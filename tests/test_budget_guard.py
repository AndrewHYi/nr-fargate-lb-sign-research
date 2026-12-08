import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
RUN = "123-1"
ACCOUNT = "000000000000"
TOPIC = f"arn:aws:sns:us-east-2:{ACCOUNT}:guard"


class BudgetGuard(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.log = self.directory / "calls"
        self.budget = {"Budget": {"BudgetType": "COST", "TimeUnit": "MONTHLY",
                                  "BudgetLimit": {"Unit": "USD", "Amount": "20"},
                                  "CalculatedSpend": {"ActualSpend": {"Unit": "USD", "Amount": "0"}}}}
        self.notice = {"NotificationType": "ACTUAL", "ComparisonOperator": "GREATER_THAN",
                       "ThresholdType": "ABSOLUTE_VALUE", "Threshold": 15, "NotificationState": "OK"}
        self.stack = {"Tags": [{"Key": "Project", "Value": "SublimateSigningProof"}, {"Key": "Purpose", "Value": "BudgetGuard"}],
                      "Parameters": [{"ParameterKey": "BudgetName", "ParameterValue": "Budget"}, {"ParameterKey": "ProofRun", "ParameterValue": ""}],
                      "Outputs": [{"OutputKey": "BudgetTopic", "OutputValue": TOPIC}]}
        executable = self.directory / "aws"
        executable.write_text("""#!/bin/sh
set -eu
echo "$1 $2" >> "$CALLS"
case "$1 $2" in
  'sts get-caller-identity') echo '000000000000' ;;
  'cloudformation list-stacks') echo '{"StackSummaries":[{"StackName":"SublimateProofBudgetGuard","StackStatus":"CREATE_COMPLETE"}]}' ;;
  'cloudformation describe-stacks') echo "$STACK" ;;
  'cloudformation describe-stack-resource') echo sp-123-1-expiry ;;
  'cloudformation deploy') : ;;
  'budgets describe-notifications-for-budget') echo "$NOTICE" ;;
  'budgets describe-subscribers-for-notification') echo "$SUBS" ;;
  'budgets describe-budget') echo "$BUDGET" ;;
  *) exit 2 ;;
esac
""")
        executable.chmod(0o755)

    def guard(self, *args):
        env = dict(os.environ, PATH=f"{self.directory}:{os.environ['PATH']}", AWS_REGION="us-east-2", BUDGET_NAME="Budget",
                   CALLS=str(self.log), STACK=json.dumps({"Stacks": [self.stack]}), BUDGET=json.dumps(self.budget),
                   NOTICE=json.dumps({"Notifications": [self.notice]}),
                   SUBS=json.dumps({"Subscribers": [{"SubscriptionType": "SNS", "Address": TOPIC}]}))
        return subprocess.run([ROOT / "infra/budget-guard.sh", *args], env=env, text=True, capture_output=True)

    def test_prepare_preserves_existing_notifications_without_test_delivery(self):
        self.assertEqual(self.guard("prepare").returncode, 0)
        calls = self.log.read_text()
        self.assertNotIn("create-notification", calls)
        self.assertNotIn("sns publish", calls)
        self.assertNotIn("lambda invoke", calls)

    def test_spent_budget_and_fired_alert_prevent_binding(self):
        self.budget["Budget"]["CalculatedSpend"]["ActualSpend"]["Amount"] = "15.01"
        self.assertNotEqual(self.guard("arm", RUN).returncode, 0)
        self.budget["Budget"]["CalculatedSpend"]["ActualSpend"]["Amount"] = "0"
        self.notice["NotificationState"] = "ALARM"
        self.assertNotEqual(self.guard("arm", RUN).returncode, 0)
        self.assertNotIn("cloudformation deploy", self.log.read_text())

    def test_only_owning_run_can_disarm(self):
        self.stack["Parameters"][1]["ParameterValue"] = RUN
        self.assertNotEqual(self.guard("disarm", "456-1").returncode, 0)
        self.assertNotIn("cloudformation deploy", self.log.read_text())
        self.assertEqual(self.guard("disarm", RUN).returncode, 0)
        self.assertIn("cloudformation deploy", self.log.read_text())
