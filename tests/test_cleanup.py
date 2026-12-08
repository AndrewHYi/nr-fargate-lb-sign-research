import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
RUN = "123-1"
BUCKET = "sublimate-proof-123-1-bucket-example"


class SessionCleanup(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.log = self.directory / "calls"
        self.summary = self.directory / "summary"
        aws = self.directory / "aws"
        aws.write_text("""#!/bin/sh
set -eu
echo "$*" >> "$CALLS"
case "$1 $2" in
  'cloudformation describe-stacks')
    if [ "$4" = run-stack-id ]; then echo "$ARCHIVED"; else echo "$LIVE"; fi ;;
  'cloudformation list-stack-resources')
    if [ -e "$MARK" ]; then echo "$AFTER"; else echo "$BEFORE"; fi ;;
  's3api list-multipart-uploads')
    if [ "$5" = --prefix ]; then
      jq -nc --arg key "${6}file" '{Uploads:[{Key:$key,UploadId:"upload-id"}]}'
    else echo '{"Uploads":[]}'; fi ;;
  's3api list-objects-v2') echo "$OBJECTS" ;;
  's3api abort-multipart-upload'|'s3 rm'|'cloudformation wait') : ;;
  'cloudformation delete-stack') touch "$MARK" ;;
  *) exit 2 ;;
esac
""")
        aws.chmod(0o755)

    def cleanup(self, key_count=0, after="DELETE_COMPLETE"):
        live = {"StackId": "run-stack-id", "StackStatus": "UPDATE_COMPLETE",
                "Tags": [{"Key": "Project", "Value": "SublimateSigningProof"}, {"Key": "ProofRun", "Value": RUN}],
                "Parameters": [{"ParameterKey": "RunId", "ParameterValue": RUN}]}
        resource = {"LogicalResourceId": "Bucket", "PhysicalResourceId": BUCKET}
        env = dict(os.environ, PATH=f"{self.directory}:{os.environ['PATH']}", AWS_REGION="us-east-2",
                   CALLS=str(self.log), MARK=str(self.directory / "deleted"), GITHUB_STEP_SUMMARY=str(self.summary),
                   LIVE=json.dumps({"Stacks": [live]}), ARCHIVED=json.dumps({"Stacks": [dict(live, StackStatus="DELETE_COMPLETE")]}),
                   BEFORE=json.dumps({"StackResourceSummaries": [dict(resource, ResourceStatus="CREATE_COMPLETE")]}),
                   AFTER=json.dumps({"StackResourceSummaries": [dict(resource, ResourceStatus=after)]}),
                   OBJECTS=json.dumps({"KeyCount": key_count}))
        return subprocess.run([ROOT / "infra/cleanup.sh", RUN], env=env, text=True, capture_output=True)

    def test_both_prefixes_are_drained_and_exact_deleted_stack_is_audited(self):
        self.assertEqual(self.cleanup().returncode, 0)
        calls = self.log.read_text()
        for prefix in ("runs", "evidence"):
            self.assertIn(f"s3api abort-multipart-upload --bucket {BUCKET} --key {prefix}/{RUN}/file", calls)
            self.assertIn(f"s3://{BUCKET}/{prefix}/{RUN}/", calls)
        self.assertIn("cloudformation describe-stacks --stack-name run-stack-id", calls)
        self.assertIn("Verified zero objects and zero open multipart uploads", self.summary.read_text())
        self.assertIn("Verified DELETE_COMPLETE", self.summary.read_text())

    def test_unexpected_object_blocks_stack_deletion(self):
        self.assertNotEqual(self.cleanup(key_count=1).returncode, 0)
        self.assertNotIn("cloudformation delete-stack", self.log.read_text())
        for call in self.log.read_text().splitlines():
            if call.startswith("s3 rm"):
                self.assertIn(call.split("/")[-3], {"runs", "evidence"})

    def test_retained_bucket_prevents_a_success_receipt(self):
        self.assertNotEqual(self.cleanup(after="DELETE_SKIPPED").returncode, 0)
        self.assertNotIn("Verified DELETE_COMPLETE", self.summary.read_text())
