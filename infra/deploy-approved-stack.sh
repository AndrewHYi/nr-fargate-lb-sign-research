#!/usr/bin/env bash
set -euo pipefail
stack=${1:?stack name} run=${2:?run ID} images=${3:?images ready} public=${4:?public demo}
: "${PROOF_TEMPLATE_URL:?}" "${PROOF_CFN_ROLE_ARN:?}" "${TASK_PERMISSIONS_BOUNDARY_ARN:?}" "${PROOF_SHUTDOWN_CRON:?}"
[[ $stack == "sublimate-proof-$run" && $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]]
# Refuse to run stale code from the default branch against a different approved template.
digest=$(shasum -a 256 infra/proof.yaml | cut -d' ' -f1)
[[ $PROOF_TEMPLATE_URL == https://*/approved/"$digest".yaml ]] || {
  echo 'The sandbox administrator must approve the checked-out infra/proof.yaml.' >&2
  exit 1
}
arguments=(
  --stack-name "$stack" --template-url "$PROOF_TEMPLATE_URL" --role-arn "$PROOF_CFN_ROLE_ARN"
  --capabilities CAPABILITY_IAM --tags "Key=Project,Value=SublimateSigningProof" "Key=ProofRun,Value=$run"
  --parameters "ParameterKey=RunId,ParameterValue=$run" "ParameterKey=ImagesReady,ParameterValue=$images"
  "ParameterKey=PublicDemo,ParameterValue=$public" "ParameterKey=TaskPermissionsBoundary,ParameterValue=$TASK_PERMISSIONS_BOUNDARY_ARN"
  "ParameterKey=ShutdownCron,ParameterValue=$PROOF_SHUTDOWN_CRON"
)
# Each workflow attempt has its own stack. Only its second phase updates it.
if [[ $images == no ]]; then
  aws cloudformation create-stack "${arguments[@]}" >/dev/null
  aws cloudformation wait stack-create-complete --stack-name "$stack"
else
  aws cloudformation update-stack "${arguments[@]}" >/dev/null
  aws cloudformation wait stack-update-complete --stack-name "$stack"
fi
