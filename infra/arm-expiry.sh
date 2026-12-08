#!/usr/bin/env bash
set -euo pipefail
run=${1:?usage: arm-expiry.sh RUN_ID-ATTEMPT UTC_DEADLINE}
deadline=${2:?supply the verified viewing deadline in UTC}
[[ $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]] || exit 2
: "${AWS_REGION:?set the commercial sandbox region}"
rule="sp-$run-expiry"
cron=$(python3 - "$deadline" <<'PY'
from datetime import datetime, timedelta, timezone
import sys
deadline = datetime.strptime(sys.argv[1], '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
now = datetime.now(timezone.utc)
if not now < deadline <= now + timedelta(hours=72, minutes=1):
    raise SystemExit('Deadline must be in the next 72 hours')
# EventBridge scheduled rules use one-minute resolution.
minute = (deadline + timedelta(seconds=59)).replace(second=0)
print(minute.strftime('cron(%M %H %d %m ? %Y)'))
PY
)
# An expected Lambda target must already exist from the stack's provisional cutoff.
target=$(aws events list-targets-by-rule --rule "$rule" --query "Targets[?Id=='stop-public-session'].Arn | [0]" --output text)
[[ $target == arn:aws:lambda:"$AWS_REGION":*:function:"$rule" ]] || { echo 'Missing shutdown target' >&2; exit 1; }
aws events put-rule --name "$rule" --schedule-expression "$cron" --state ENABLED --output json >/dev/null
aws events describe-rule --name "$rule" --output json | jq -e --arg cron "$cron" '.State=="ENABLED" and .ScheduleExpression==$cron' >/dev/null
echo "Verified AWS shutdown timer for $deadline."
