#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
run=${1:?expected original RUN_ID-ATTEMPT}
deadline=$(infra/publish-session.sh require-open "$run")
stack="sublimate-proof-$run"
sha=$(git rev-parse HEAD)
info=$(aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0]' --output json)
jq -e --arg run "$run" --arg role "$PROOF_CFN_ROLE_ARN" '.RoleARN==$role and
  (.StackStatus == "UPDATE_COMPLETE" or .StackStatus == "UPDATE_ROLLBACK_COMPLETE") and
  (.Tags|any(.Key=="Project" and .Value=="SublimateSigningProof")) and
  (.Tags|any(.Key=="ProofRun" and .Value==$run)) and
  (.Parameters|any(.ParameterKey=="PublicDemo" and .ParameterValue=="yes")) and
  (.Parameters|any(.ParameterKey=="ImagesReady" and .ParameterValue=="yes"))' <<< "$info" >/dev/null
output() { jq -er --arg k "$1" '.Outputs[]|select(.OutputKey==$k).OutputValue' <<< "$info"; }
repo=$(output Repository)
origin=$(output PublicOrigin)
cluster=$(output ClusterName)
previous=$(jq -r '.Parameters[]|select(.ParameterKey=="DemoImageTagSuffix").ParameterValue' <<< "$info")
base=${previous#-}
if [[ -z $base ]]; then
  base=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/${run%-*}" --jq .head_sha)
fi
[[ $base =~ ^[a-f0-9]{40}$ && $origin == https://*.execute-api."$AWS_REGION".amazonaws.com ]]
git diff --exit-code "$base" "$sha" -- infra/proof.yaml >/dev/null || {
  echo 'An image-only refresh needs the same stack template.' >&2; exit 1;
}
digest=$(sha256sum infra/proof.yaml | cut -d' ' -f1)
[[ $PROOF_TEMPLATE_URL == https://*/approved/"$digest".yaml ]]
rule="sp-$run-expiry"
active() {
  [[ $(infra/publish-session.sh require-open "$run") == "$deadline" ]]
  local remaining expected
  remaining=$(( $(date -u -d "$deadline" +%s) - $(date -u +%s) ))
  (( remaining > 900 )) || { echo 'The session is too close to its scheduled shutdown.' >&2; return 1; }
  expected=$(date -u -d "@$(( ( $(date -u -d "$deadline" +%s) + 59 ) / 60 * 60 ))" '+cron(%M %H %d %m ? %Y)')
  aws events describe-rule --name "$rule" --output json |
    jq -e --arg cron "$expected" '.State=="ENABLED" and .ScheduleExpression==$cron' >/dev/null
  aws ecs describe-services --cluster "$cluster" --services "${services[@]}" --output json |
    jq -e '.services|length==2 and all(.[];.status=="ACTIVE" and .desiredCount==1 and .runningCount==1)' >/dev/null
  curl --fail --silent --show-error --max-time 10 "$origin/" >/dev/null
}
services=()
for service in ServiceA ServiceB; do
  services+=("$(aws cloudformation describe-stack-resource --stack-name "$stack" --logical-resource-id "$service" --query 'StackResourceDetail.PhysicalResourceId' --output text)")
done
active
if [[ $previous != "-$sha" ]]; then
  aws ecr get-login-password | docker login "${repo%%/*}" --username AWS --password-stdin >/dev/null
  node site/build-session-gallery.mjs
  for app in evaporate sublimate; do
    tag="$app-$sha"
    result=$(aws ecr batch-get-image --repository-name "${repo#*/}" --image-ids "imageTag=$tag" --output json)
    if jq -e '.images|length==0' <<< "$result" >/dev/null; then
      jq -e '.failures|length==1 and .[0].failureCode=="ImageNotFound"' <<< "$result" >/dev/null
      docker build --tag "$repo:$tag" "demos/$app"
      docker push "$repo:$tag"
    fi
  done
  active
  parameters=$(jq -c --arg tag "-$sha" '[.Parameters[]|select(.ParameterKey!="DemoImageTagSuffix")|
    {ParameterKey,UsePreviousValue:true}] + [{ParameterKey:"DemoImageTagSuffix",ParameterValue:$tag}]' <<< "$info")
  aws cloudformation update-stack --stack-name "$stack" --template-url "$PROOF_TEMPLATE_URL" \
    --role-arn "$PROOF_CFN_ROLE_ARN" --capabilities CAPABILITY_IAM --parameters "$parameters" \
    --tags Key=Project,Value=SublimateSigningProof "Key=ProofRun,Value=$run" >/dev/null
  aws cloudformation wait stack-update-complete --stack-name "$stack"
fi
active
echo "origin=$origin" >> "$GITHUB_OUTPUT"
echo "Updated apps for $run. Its public window ends at $deadline." >> "$GITHUB_STEP_SUMMARY"
