#!/usr/bin/env bash
set -euo pipefail
run=${1:?usage: infra/cleanup.sh GITHUB_RUN_ID-ATTEMPT}
[[ $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]] || { echo 'Invalid run ID' >&2; exit 2; }
: "${AWS_REGION:?set AWS_REGION to the commercial sandbox region}"
stack="sublimate-proof-$run"
errors=$(mktemp)
trap 'rm -f "$errors"' EXIT

# A stack interrupted during creation may have no outputs. Use its tagged identity and
# CloudFormation's physical resource list. Never infer a bucket from an account-wide search.
for ((n=0; n<150; n++)); do
  if ! description=$(aws cloudformation describe-stacks --stack-name "$stack" --output json 2>"$errors"); then
    if grep -Fq "Stack with id $stack does not exist" "$errors"; then
      echo "No remaining stack for $run"
      exit 0
    fi
    cat "$errors" >&2
    exit 1
  fi
  jq -e --arg run "$run" '.Stacks[0] | (.Tags|map({key:.Key,value:.Value})|from_entries) as $tags |
    $tags.Project=="SublimateSigningProof" and $tags.ProofRun==$run and
    (.Parameters | any(.ParameterKey=="RunId" and .ParameterValue==$run))' >/dev/null <<< "$description" || {
      echo 'Stack identity did not match this proof run' >&2; exit 1;
    }
  status=$(jq -er '.Stacks[0].StackStatus' <<< "$description")
  if [[ $status == DELETE_IN_PROGRESS ]]; then
    aws cloudformation wait stack-delete-complete --stack-name "$stack"
    exit 0
  fi
  [[ $status == *_IN_PROGRESS ]] || break
  sleep 10
done
[[ $status != *_IN_PROGRESS ]] || { echo 'Stack operation still in progress; retry cleanup' >&2; exit 1; }
resources=$(aws cloudformation list-stack-resources --stack-name "$stack" --output json)
physical() {
  jq -r --arg name "$1" '.StackResourceSummaries[] |
    select(.LogicalResourceId==$name and .ResourceStatus!="DELETE_COMPLETE") | .PhysicalResourceId // empty' <<< "$resources"
}
cluster=$(physical Cluster)
if [[ -n $cluster ]]; then
  # Only this stack's one-off task and services may still write into the bucket.
  tasks=$(aws ecs list-tasks --cluster "$cluster" --started-by "$run" --output json)
  while IFS= read -r task; do
    aws ecs stop-task --cluster "$cluster" --task "$task" --output json >/dev/null
    aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task"
  done < <(jq -r '.taskArns[]' <<< "$tasks")
  for logical in ServiceA ServiceB; do
    service=$(physical "$logical")
    if [[ -n $service ]]; then
      aws ecs update-service --cluster "$cluster" --service "$service" --desired-count 0 --output json >/dev/null
      aws ecs wait services-stable --cluster "$cluster" --services "$service"
    fi
  done
fi
bucket=$(physical Bucket)
if [[ -n $bucket ]]; then
  uploads=$(aws s3api list-multipart-uploads --bucket "$bucket" --prefix "runs/$run/" --output json)
  while IFS= read -r row; do
    aws s3api abort-multipart-upload --bucket "$bucket" --key "$(jq -r '.Key' <<< "$row")" \
      --upload-id "$(jq -r '.UploadId' <<< "$row")"
  done < <(jq -c '.Uploads[]?' <<< "$uploads")
  for prefix in runs evidence; do
    aws s3 rm --only-show-errors --recursive "s3://$bucket/$prefix/$run/"
  done
fi
aws cloudformation delete-stack --stack-name "$stack"
aws cloudformation wait stack-delete-complete --stack-name "$stack"
echo "Removed proof stack for $run"
