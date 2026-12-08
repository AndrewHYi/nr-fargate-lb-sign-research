#!/usr/bin/env bash
# Read-only operator check, run in the original account and region within 90 days.
set -euo pipefail
run=${1:?usage: infra/verify-cleanup.sh GITHUB_RUN_ID-ATTEMPT}
[[ $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]] || exit 2
: "${AWS_REGION:?set AWS_REGION to the original commercial sandbox region}"
export AWS_PAGER=''
stack="sublimate-proof-$run"
id=$(aws cloudformation list-stacks --region "$AWS_REGION" --output json |
  jq -er --arg stack "$stack" '[.StackSummaries[] | select(.StackName==$stack)] |
    if length==1 and .[0].StackStatus=="DELETE_COMPLETE" then .[0].StackId
    else error("Expected one DELETE_COMPLETE record for " + $stack) end')
aws cloudformation list-stack-resources --region "$AWS_REGION" --stack-name "$id" --output json |
  jq -e '.StackResourceSummaries | length>0 and all(.[]; .ResourceStatus=="DELETE_COMPLETE")' >/dev/null
aws s3api list-buckets --prefix "$stack-bucket-" --output json |
  jq -e '.Buckets == []' >/dev/null
echo "Verified DELETE_COMPLETE, deleted stack resources and no owned proof bucket for $run."
