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
        self.active = ["SublimateProofBudgetGuard"]
        self.deleted = []
        self.subscribers = [{"SubscriptionType": "SNS", "Address": TOPIC}]
        self.stack = {"StackId": "guard-stack-id",
                      "Tags": [{"Key": "Project", "Value": "SublimateSigningProof"}, {"Key": "Purpose", "Value": "BudgetGuard"}],
                      "Parameters": [{"ParameterKey": "BudgetName", "ParameterValue": "Budget"}, {"ParameterKey": "ProofRun", "ParameterValue": ""}],
                      "Outputs": [{"OutputKey": "BudgetTopic", "OutputValue": TOPIC}]}
        executable = self.directory / "aws"
        executable.write_text("""#!/bin/sh
set -eu
echo "$*" >> "$CALLS"
case "$1 $2" in
  'sts get-caller-identity') echo '000000000000' ;;
  'cloudformation list-stacks') echo "$STACKS" ;;
  'cloudformation describe-stacks') echo "$STACK" ;;
  'cloudformation describe-stack-resource') echo sp-123-1-expiry ;;
  'cloudformation deploy'|'cloudformation delete-stack'|'cloudformation wait'|'budgets delete-subscriber') : ;;
  'budgets describe-notifications-for-budget') echo "$NOTICE" ;;
  'budgets describe-subscribers-for-notification') echo "$SUBS" ;;
  'budgets describe-budget') echo "$BUDGET" ;;
  'sns list-subscriptions-by-topic') echo "$BINDING" ;;
  'lambda get-policy') echo "$PERMISSION" ;;
  *) exit 2 ;;
esac
""")
        executable.chmod(0o755)

    def guard(self, *args):
        policy = {"Effect": "Allow", "Principal": {"Service": "sns.amazonaws.com"}, "Action": "lambda:InvokeFunction",
                  "Condition": {"ArnLike": {"AWS:SourceArn": TOPIC}, "StringEquals": {"AWS:SourceAccount": ACCOUNT}}}
        env = dict(os.environ, PATH=f"{self.directory}:{os.environ['PATH']}", AWS_REGION="us-east-2", BUDGET_NAME="Budget",
                   CALLS=str(self.log), STACK=json.dumps({"Stacks": [self.stack]}), BUDGET=json.dumps(self.budget),
                   STACKS=json.dumps({"StackSummaries": [{"StackName": name, "StackStatus": status}
                                         for status, names in [("CREATE_COMPLETE", self.active), ("DELETE_COMPLETE", self.deleted)]
                                         for name in names]}),
                   BINDING=json.dumps({"Subscriptions": [{"Protocol": "lambda", "SubscriptionArn": TOPIC + ":binding",
                                      "Endpoint": f"arn:aws:lambda:us-east-2:{ACCOUNT}:function:sp-{RUN}-expiry"}]}),
                   PERMISSION=json.dumps({"Policy": json.dumps({"Statement": [policy]})}),
                   NOTICE=json.dumps({"Notifications": [self.notice]}),
                   SUBS=json.dumps({"Subscribers": self.subscribers}))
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

    def test_guard_survives_while_run_exists(self):
        self.active.append(f"sublimate-proof-{RUN}")
        self.stack["Parameters"][1]["ParameterValue"] = RUN
        self.assertNotEqual(self.guard("disarm", RUN).returncode, 0)
        self.assertNotEqual(self.guard("retire").returncode, 0)
        self.stack["Parameters"][1]["ParameterValue"] = ""
        self.assertNotEqual(self.guard("retire").returncode, 0)
        calls = self.log.read_text()
        self.assertNotIn("cloudformation deploy", calls)
        self.assertNotIn("budgets delete-", calls)
        self.assertNotIn("cloudformation delete-", calls)

    def test_permanent_retirement_removes_only_project_subscriber(self):
        self.subscribers.append({"SubscriptionType": "EMAIL", "Address": "operator@example.org"})
        self.assertEqual(self.guard("retire").returncode, 0)
        calls = self.log.read_text()
        self.assertIn(f"--subscriber SubscriptionType=SNS,Address={TOPIC}", calls)
        self.assertNotIn("operator@example.org", calls)
        self.assertNotIn("delete-budget", calls)
        self.assertNotIn("delete-notification", calls)
        self.assertIn("cloudformation delete-stack --region us-east-2 --stack-name guard-stack-id", calls)
        self.assertIn("cloudformation wait stack-delete-complete", calls)

    def test_retirement_resumes_after_removing_subscriber(self):
        self.subscribers = [{"SubscriptionType": "EMAIL", "Address": "operator@example.org"}]
        self.assertEqual(self.guard("retire").returncode, 0)
        self.assertNotIn("budgets delete-", self.log.read_text())
        self.assertIn("cloudformation wait stack-delete-complete", self.log.read_text())

    def test_arm_releases_only_a_confirmed_deleted_previous_run(self):
        self.stack["Parameters"][1]["ParameterValue"] = "456-1"
        self.assertNotEqual(self.guard("arm", RUN).returncode, 0)
        self.active.append("sublimate-proof-456-1")
        self.assertNotEqual(self.guard("arm", RUN).returncode, 0)
        self.assertNotIn("cloudformation deploy", self.log.read_text())
        self.active.pop()
        self.deleted.append("sublimate-proof-456-1")
        self.assertEqual(self.guard("arm", RUN).returncode, 0)
        deploys = [line for line in self.log.read_text().splitlines() if "cloudformation deploy" in line]
        self.assertEqual(len(deploys), 2)
        self.assertIn("ProofRun= --no-fail", deploys[0])
        self.assertIn(f"ProofRun={RUN} --no-fail", deploys[1])
