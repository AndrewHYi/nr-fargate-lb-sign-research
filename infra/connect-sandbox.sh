#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
policy=${1:?usage: infra/connect-sandbox.sh APPROVED_SANDBOX_MANAGED_POLICY_ARN}
region=${AWS_REGION:-us-east-2}
repo=AndrewHYi/nr-fargate-lb-sign-research
issuer=token.actions.githubusercontent.com
stack=SublimateProofGitHubAccess
export AWS_PAGER=''
account=$(aws sts get-caller-identity --region "$region" --query Account --output text)
[[ $policy == "arn:aws:iam::${account}:policy/"?* ]] || {
  echo 'Supply a sandbox policy owned by the authenticated commercial AWS account.' >&2
  exit 2
}
aws iam get-policy --policy-arn "$policy" --query 'Policy.Arn' --output text >/dev/null
# Check access to the named repo before making changes to IAM.
gh api "repos/$repo" | jq -e '.permissions.admin' >/dev/null
issuer_arn="arn:aws:iam::$account:oidc-provider/$issuer"
providers=$(aws iam list-open-id-connect-providers --output json)
if ! jq -e --arg arn "$issuer_arn" 'any(.OpenIDConnectProviderList[]; .Arn == $arn)' <<<"$providers" >/dev/null; then
  aws iam create-open-id-connect-provider --url "https://$issuer" --client-id-list sts.amazonaws.com >/dev/null
fi
aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$issuer_arn" --output json |
  jq -e '.ClientIDList | index("sts.amazonaws.com") != null' >/dev/null || {
    echo 'The account GitHub OIDC provider must allow the sts.amazonaws.com audience.' >&2
    exit 1
  }
aws cloudformation deploy --region "$region" --stack-name "$stack" --template-file infra/sandbox-role.yaml \
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset --parameter-overrides "DeploymentPolicyArn=$policy"
role=$(aws cloudformation describe-stacks --region "$region" --stack-name "$stack" \
  --query "Stacks[0].Outputs[?OutputKey=='RoleArn'].OutputValue | [0]" --output text)
[[ $role == "arn:aws:iam::$account:role/SublimateProofGitHubActions" ]]
gh variable set AWS_PROOF_REGION --repo "$repo" --body "$region"
gh variable set AWS_PROOF_ROLE_ARN --repo "$repo" --body "$role"
echo "Sandbox role connected for $repo in $region."
