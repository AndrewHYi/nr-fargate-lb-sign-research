#!/usr/bin/env bash
# Run with account-operator credentials. The public GitHub workflow has no access to this guard.
set -euo pipefail
cd "$(dirname "$0")"
export AWS_PAGER=''
mode=${1:?usage: budget-guard.sh prepare|arm|disarm|retire [RUN_ID-ATTEMPT]}
run=${2:-}
case $mode in
  prepare|retire) [[ -z $run ]] || exit 2 ;;
  arm|disarm) [[ $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]] || exit 2 ;;
  *) exit 2 ;;
esac
: "${BUDGET_NAME:?set the existing monthly USD budget name}"
: "${AWS_REGION:?set the region of the public session}"
stack=SublimateProofBudgetGuard
account=$(aws sts get-caller-identity --region "$AWS_REGION" --query Account --output text)
notice='{"NotificationType":"ACTUAL","ThresholdType":"ABSOLUTE_VALUE","ComparisonOperator":"GREATER_THAN","Threshold":15}'
budget() {
  aws budgets "$@" --region us-east-1 --account-id "$account" --budget-name "$BUDGET_NAME" --output json
}
deploy() {
  aws cloudformation deploy --region "$AWS_REGION" --stack-name "$stack" --template-file budget-guard.yaml \
    --parameter-overrides "BudgetName=$BUDGET_NAME" "ProofRun=$1" --no-fail-on-empty-changeset \
    --tags Project=SublimateSigningProof Purpose=BudgetGuard
}
describe() {
  aws cloudformation describe-stacks --stack-name "$stack" --region "$AWS_REGION" --output json
}
# list-stacks omits template parameters and secrets from unrelated stacks.
inventory=$(aws cloudformation list-stacks --region "$AWS_REGION" --output json)
active=$(jq -c '[.StackSummaries[] | select(.StackStatus!="DELETE_COMPLETE").StackName]' <<< "$inventory")
if ! jq -e --arg name "$stack" 'index($name) != null' <<< "$active" >/dev/null; then
  [[ $mode == prepare ]] || { echo 'Prepare the budget guard first.' >&2; exit 1; }
  deploy ''
fi
info=$(describe)
jq -e --arg budget "$BUDGET_NAME" '.Stacks[0] | (.Tags|any(.Key=="Purpose" and .Value=="BudgetGuard")) and
  (.Tags|any(.Key=="Project" and .Value=="SublimateSigningProof")) and
  (.Parameters|any(.ParameterKey=="BudgetName" and .ParameterValue==$budget))' <<< "$info" >/dev/null
bound=$(jq -er '.Stacks[0].Parameters[]|select(.ParameterKey=="ProofRun").ParameterValue' <<< "$info")
topic=$(jq -er '.Stacks[0].Outputs[]|select(.OutputKey=="BudgetTopic").OutputValue' <<< "$info")

if [[ $mode == disarm ]]; then
  [[ -n $bound ]] || exit 0
  [[ $bound == "$run" ]] || { echo 'The guard belongs to another session.' >&2; exit 1; }
  jq -e --arg name "sublimate-proof-$run" 'index($name) == null' <<< "$active" >/dev/null || {
    echo 'Finish deleting the proof stack before disarming its budget guard.' >&2; exit 1;
  }
  deploy ''
  exit 0
fi
if [[ -n $bound && $mode == arm && $bound != "$run" ]]; then
  jq -e --arg name "sublimate-proof-$bound" '[.StackSummaries[]|select(.StackName==$name)] |
    length==1 and .[0].StackStatus=="DELETE_COMPLETE"' <<< "$inventory" >/dev/null || {
    echo "The previous session ($bound) has no confirmed deletion. Check it before arming." >&2; exit 1;
  }
fi

notice_state() {
  budget describe-notifications-for-budget | jq -r --argjson n "$notice" '.Notifications[] |
    select(contains($n)) | .NotificationState'
}
check_budget() {
  budget describe-budget | jq -e '.Budget | .BudgetType=="COST" and .TimeUnit=="MONTHLY" and
    .BudgetLimit.Unit=="USD" and (.BudgetLimit.Amount|tonumber)==20 and
    .CalculatedSpend.ActualSpend.Unit=="USD" and (.CalculatedSpend.ActualSpend.Amount|tonumber)<15' >/dev/null &&
    [[ $(notice_state) == OK ]]
}
state=$(notice_state)
if [[ $mode == retire ]]; then
  if [[ -n $bound ]] || ! jq -e 'all(.[]; startswith("sublimate-proof-") | not)' <<< "$active" >/dev/null; then
    echo 'Finish deleting all proof stacks and disarm the guard before retiring it.' >&2; exit 1;
  fi
  # DeleteSubscriber removes the notification only when its last subscriber is removed.
  if [[ -n $state ]]; then
    subscribers=$(budget describe-subscribers-for-notification --notification "$notice")
    if jq -e --arg topic "$topic" 'any(.Subscribers[]; .SubscriptionType=="SNS" and .Address==$topic)' \
        <<< "$subscribers" >/dev/null; then
      budget delete-subscriber --notification "$notice" --subscriber "SubscriptionType=SNS,Address=$topic"
    fi
  fi
  id=$(jq -er '.Stacks[0].StackId' <<< "$info")
  aws cloudformation delete-stack --region "$AWS_REGION" --stack-name "$id"
  aws cloudformation wait stack-delete-complete --region "$AWS_REGION" --stack-name "$id"
  exit 0
fi
if [[ -z $state ]]; then
  [[ $mode == prepare && -z $bound ]] || { echo 'Prepare the notification before binding a session.' >&2; exit 1; }
  budget create-notification --notification "$notice" --subscribers "SubscriptionType=SNS,Address=$topic"
fi
budget describe-subscribers-for-notification --notification "$notice" |
  jq -e --arg topic "$topic" '[.Subscribers[]|select(.SubscriptionType=="SNS").Address]==[$topic]' >/dev/null
[[ $mode == arm ]] || { echo 'Verified the budget notification and its dedicated SNS topic.'; exit 0; }
physical=$(aws cloudformation describe-stack-resource --region "$AWS_REGION" --stack-name "sublimate-proof-$run" \
  --logical-resource-id ExpiryFunction --query StackResourceDetail.PhysicalResourceId --output text)
[[ $physical == "sp-$run-expiry" ]] || { echo 'Shutdown function identity mismatch.' >&2; exit 1; }
check_budget || { echo 'Budget is not verified below USD 15 with an OK alert. Close the public session immediately.' >&2; exit 1; }
if [[ -n $bound && $bound != "$run" ]]; then deploy ''; fi
deploy "$run"
# Actual alerts fire once per budget period. Recheck for a crossing while binding.
check_budget || { echo 'Budget crossed or became unavailable while arming. Close the public session immediately.' >&2; exit 1; }
function_arn="arn:aws:lambda:$AWS_REGION:$account:function:$physical"
aws sns list-subscriptions-by-topic --region "$AWS_REGION" --topic-arn "$topic" --output json |
  jq -e --arg fn "$function_arn" '.Subscriptions|length==1 and
    any(.Protocol=="lambda" and .Endpoint==$fn and (.SubscriptionArn|startswith("arn:")))' >/dev/null
aws lambda get-policy --region "$AWS_REGION" --function-name "$physical" --output json |
  jq -e --arg topic "$topic" --arg account "$account" '.Policy|fromjson|.Statement|any(
    .Effect=="Allow" and .Principal.Service=="sns.amazonaws.com" and .Action=="lambda:InvokeFunction" and
    .Condition.ArnLike["AWS:SourceArn"]==$topic and .Condition.StringEquals["AWS:SourceAccount"]==$account)' >/dev/null
echo "Verified the \$15 budget shutdown binding for $run."
