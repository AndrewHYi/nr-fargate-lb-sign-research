#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_REGION=${AWS_REGION:-us-east-2} AWS_PAGER=''
repo=AndrewHYi/nr-fargate-lb-sign-research
stack=SublimateProofControls
# Snapshot the exact bytes approved by the account administrator.
template=$(mktemp)
trap 'rm -f "$template"' EXIT
cp infra/proof.yaml "$template"
digest=$(shasum -a 256 "$template" | cut -d' ' -f1)
gh api "repos/$repo" | jq -e '.permissions.admin' >/dev/null
gh api "repos/$repo/actions/oidc/customization/sub" | jq -e '
  .use_default and .use_immutable_subject and
  .sub_claim_prefix == "repo:AndrewHYi@3378171/nr-fargate-lb-sign-research@1487620215"' >/dev/null
aws cloudformation deploy --region "$AWS_REGION" --stack-name "$stack" \
  --template-file infra/sandbox-controls.yaml --capabilities CAPABILITY_IAM \
  --parameter-overrides "TemplateDigest=$digest" --no-fail-on-empty-changeset
outputs=$(aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].Outputs' --output json)
get_output() { jq -er --arg key "$1" '.[] | select(.OutputKey==$key).OutputValue' <<<"$outputs"; }
bucket=$(get_output TemplateBucket)
aws s3api put-object --bucket "$bucket" --key "approved/$digest.yaml" --body "$template" >/dev/null
infra/connect-sandbox.sh "$(get_output DeploymentPolicyArn)"
gh variable set AWS_PROOF_TASK_BOUNDARY_ARN --repo "$repo" --body "$(get_output TaskBoundaryArn)"
gh variable set AWS_PROOF_CFN_ROLE_ARN --repo "$repo" --body "$(get_output CloudFormationRoleArn)"
gh variable set AWS_PROOF_TEMPLATE_URL --repo "$repo" --body "$(get_output TemplateUrl)"
echo "Connected approved proof template $digest."
