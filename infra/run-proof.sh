#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
run=${1:?usage: infra/run-proof.sh GITHUB_RUN_ID-ATTEMPT OUTPUT_DIRECTORY}
output_dir=${2:?supply an empty output directory}
public=no
case ${3:-proof} in
  proof) ;;
  public-demo) public=yes ;;
  *) echo 'Expected proof or public-demo' >&2; exit 2 ;;
esac
[[ $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]] || { echo 'Invalid run ID' >&2; exit 2; }
[[ ! -e $output_dir ]] || { echo 'Output directory already exists' >&2; exit 2; }
: "${AWS_REGION:?set AWS_REGION to the commercial sandbox region}"
principal=$(aws sts get-caller-identity --query Arn --output text)
[[ $principal == arn:aws:* && $AWS_REGION != us-gov-* && $AWS_REGION != cn-* && $AWS_REGION != us-is* ]] || {
  echo 'This proof requires a commercial AWS sandbox' >&2; exit 2;
}
stack="sublimate-proof-$run"
# The initial cutoff also covers a failed public smoke test or an interrupted Actions run.
export PROOF_SHUTDOWN_CRON
PROOF_SHUTDOWN_CRON=$(python3 -c "from datetime import datetime, timedelta, timezone; print((datetime.now(timezone.utc)+timedelta(hours=2)).strftime('cron(%M %H %d %m ? %Y)'))")
deploy() {
  if [[ -n ${PROOF_TEMPLATE_URL:-} ]]; then
    infra/deploy-approved-stack.sh "$stack" "$run" "$1" "$2"
    return
  fi
  aws cloudformation deploy --stack-name "$stack" --template-file infra/proof.yaml \
    --capabilities CAPABILITY_IAM --parameter-overrides "RunId=$run" "ImagesReady=$1" \
    "PublicDemo=$2" "ShutdownCron=$PROOF_SHUTDOWN_CRON" "TaskPermissionsBoundary=${TASK_PERMISSIONS_BOUNDARY_ARN:-}" \
    --tags "Project=SublimateSigningProof" "ProofRun=$run"
}
outputs() {
  aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].Outputs' --output json |
    jq -ec 'map({key:.OutputKey,value:.OutputValue}) | from_entries'
}
deploy no no
base=$(outputs)
repo=$(jq -er '.Repository' <<< "$base")
registry=${repo%%/*}
aws ecr get-login-password | docker login "$registry" --username AWS --password-stdin
node site/build-session-gallery.mjs
for demo in evaporate sublimate; do
  docker build --platform linux/amd64 --tag "$repo:$demo" "demos/$demo"
  docker push "$repo:$demo"
done
docker build --platform linux/amd64 --build-context demo-catalog=demos/sublimate/implementations --tag "$repo:proof" proof
docker push "$repo:proof"
deploy yes "$public"
ready=$(outputs)
cluster=$(jq -er '.ClusterName' <<< "$ready")
definition=$(jq -er '.ProofDefinition' <<< "$ready")
network=$(jq -c '{awsvpcConfiguration:{subnets:[.ProofSubnet],securityGroups:[.ProofSecurity],assignPublicIp:"ENABLED"}}' <<< "$ready")
overrides=$(jq -nc --arg parent "$(git rev-parse HEAD)" --arg evaporate "$(git -C demos/evaporate rev-parse HEAD)" \
  --arg sublimate "$(git -C demos/sublimate rev-parse HEAD)" --arg library "$(git -C packages/sublimate rev-parse HEAD)" \
  '{containerOverrides:[{name:"proof",environment:[$ARGS.named | to_entries[] | {name:((.key | ascii_upcase) + "_COMMIT"),value:.value}]}]}')
started=$(aws ecs run-task --cluster "$cluster" --task-definition "$definition" --launch-type FARGATE \
  --started-by "$run" --network-configuration "$network" --overrides "$overrides" --output json)
task=$(jq -er 'select((.failures|length)==0 and (.tasks|length)==1) | .tasks[0].taskArn' <<< "$started")
# The standard tasks-stopped waiter times out after ~10 minutes. Allow 20 minutes for the registered cases.
for ((i=0; i<120; i++)); do
  info=$(aws ecs describe-tasks --cluster "$cluster" --tasks "$task" --output json)
  if jq -e '.tasks[0].lastStatus=="STOPPED"' >/dev/null <<< "$info"; then break; fi
  sleep 10
done
if ! jq -e '.tasks[0] | .lastStatus=="STOPPED" and (.containers | any(.name=="proof" and .exitCode==0))' >/dev/null <<< "$info"; then
  group=$(aws cloudformation describe-stack-resource --stack-name "$stack" --logical-resource-id Logs --query 'StackResourceDetail.PhysicalResourceId' --output text)
  # Only fixed diagnostic strings from proof/run.mjs are logged. Never dump browser or AWS payloads.
  aws logs get-log-events --log-group-name "$group" --log-stream-name "proof/proof/${task##*/}" \
    --query 'events[].message' --output text >&2 || true
  echo 'Fargate proof did not exit successfully' >&2
  exit 1
fi
bucket=$(jq -er '.BucketName' <<< "$ready")
mkdir -p "$output_dir"
artifacts=$(node proof/matrix.mjs "$run")
while IFS= read -r artifact; do
  mkdir -p "$output_dir/$(dirname "$artifact")"
  for ext in webm json; do
    aws s3 cp --only-show-errors "s3://$bucket/evidence/$run/$artifact.$ext" "$output_dir/$artifact.$ext"
  done
done <<< "$artifacts"
