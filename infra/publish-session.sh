#!/usr/bin/env bash
# The live index is also the public-session reservation. GitHub checks its blob SHA on every update.
set -euo pipefail
export LC_ALL=C
mode=${1:?expected reserve, require-starting, open, refresh-links, require-open, open-run, due, retire or close}
run=${2:-}
run_pattern='[1-9][0-9]*-[1-9][0-9]*'
utc_pattern='[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z'
if [[ $mode != due && $mode != open-run && ! $run =~ ^${run_pattern}$ ]]; then
  echo 'Invalid run ID' >&2
  exit 2
fi
repo=AndrewHYi/nr-fargate-lb-sign-research
branch=live-fargate
path="repos/$repo/contents/README.md"
workflow="https://github.com/$repo/actions/runs/${run%-*}/attempts/${run##*-}"
current=$(gh api "$path?ref=$branch")
sha=$(jq -er .sha <<< "$current")
body=$(jq -er '.content | gsub("\\s"; "") | @base64d' <<< "$current")
first=${body%%$'\n'*}
owner=''
phase=''
expires=''
marker="^<!-- public-fargate:($run_pattern) phase=(starting|open|closing) expires=($utc_pattern) -->$"
legacy="^<!-- public-fargate:($run_pattern) -->$"
if [[ $first =~ $marker ]]; then
  owner=${BASH_REMATCH[1]}
  phase=${BASH_REMATCH[2]}
  expires=${BASH_REMATCH[3]}
elif [[ $first =~ $legacy ]]; then
  owner=${BASH_REMATCH[1]}
  phase=open
  # Older one-hour sessions saved a human-readable UTC deadline.
  legacy_deadline='Viewing window ends around ([0-9]{4}-[0-9]{2}-[0-9]{2}) ([0-9]{2}:[0-9]{2}) UTC'
  if [[ $body =~ $legacy_deadline ]]; then
    expires="${BASH_REMATCH[1]}T${BASH_REMATCH[2]}:00Z"
  fi
elif [[ $body == *'<!-- public-fargate:'* ]]; then
  echo 'Unrecognized public session marker' >&2
  exit 1
fi
now=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
case $mode in
  due)
    if [[ -n $owner && ( $phase == closing || ( -n $expires && ! $now < $expires ) ) ]]; then
      echo "$owner"
    fi
    exit 0
    ;;
  open-run)
    if [[ $phase == open && $now < $expires ]]; then echo "$owner"; fi
    exit 0
    ;;
  require-open)
    [[ $owner == "$run" && $phase == open && -n $expires && $now < $expires ]] || {
      echo "No active viewing window for $run" >&2; exit 1;
    }
    echo "$expires"
    exit 0
    ;;
  require-starting|open|refresh-links)
    expected=starting
    if [[ $mode == refresh-links ]]; then expected=open; fi
    if [[ $owner != "$run" || $phase != "$expected" || ! $now < $expires ]]; then
      echo "Expected a current $expected session for $run" >&2
      exit 1
    fi
    [[ $mode != require-starting ]] || exit 0
    origin=${3:?expected a verified public origin}
    [[ $origin =~ ^https://[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com$ ]] || exit 2
    if [[ $mode == refresh-links ]]; then
      [[ $body == *"[Open the AWS demo menu]($origin/)"* ]] || exit 2
      deadline=$expires
    else
      deadline=${4:?expected verified viewing deadline in UTC}
    fi
    candidates=$(node "$(dirname "$0")/../scripts/candidate-links.mjs" "$origin")
    phase=open
    description=$(cat <<MARKDOWN
**Viewing window ends at $deadline.** [Open all upload demos]($origin/a/sublimate/gallery/) on this AWS domain. In the S3 demos below, click **Upload test image** to send the 36 MiB test card to Amazon S3. After a successful upload, open the S3 image link or share it for up to 15 minutes.

The **Before** demo uses the stock EvaporateJS signer. Every **After** demo uses a complete S3 URL from the task that signs the part.

1. [Before · EvaporateJS]($origin/a/evaporate/?scenario=cross). Watch task B sign part 6 and S3 reject the PUT.
2. [After · Sublimate]($origin/a/sublimate/?scenario=success). Watch S3 accept task B’s sixth part and the upload complete.
$candidates

Open [Candidate implementations]($origin/a/sublimate/gallery/candidates.html) to try Seep on the same AWS domain. Its signing and storage simulator keeps the image in your tab.

[Open the AWS demo menu]($origin/) (baseline pair) · [Verification run]($workflow)
MARKDOWN
)
    ;;
  reserve)
    if [[ -n $owner ]]; then
      echo "Session $owner is still $phase. Wait for its cleanup before opening another session." >&2
      exit 1
    fi
    phase=starting
    deadline=${3:?expected startup deadline in UTC}
    description="The [verification run]($workflow) is preparing the demos. Verified links will appear here."
    ;;
  retire|close)
    [[ $owner == "$run" ]] || exit 0
    if [[ $mode == retire ]]; then
      [[ $phase != closing ]] || exit 0
      phase=closing
      deadline=$now
      description="**The public viewing window is closing.** AWS cleanup for [session $run]($workflow) is in progress."
    else
      description="**The public viewing window is closed.** Each open session lists the Before demo and all registered After demos here.

[Last session]($workflow) · [How to open a session](https://github.com/$repo/blob/main/docs/deployment.md#open-the-live-demos-on-the-internet)"
    fi
    ;;
  *) echo 'Unknown public session operation' >&2; exit 2 ;;
esac

content="# Live Fargate upload demos

$description"
if [[ $mode != close ]]; then
  [[ $deadline =~ ^${utc_pattern}$ ]] || { echo 'Invalid UTC deadline' >&2; exit 2; }
  if [[ $mode != retire && ! $now < $deadline ]]; then
    echo 'Deadline must be in the future' >&2
    exit 2
  fi
  content="<!-- public-fargate:$run phase=$phase expires=$deadline -->
$content"
fi
jq -n --arg branch "$branch" --arg sha "$sha" --arg body "$content" --arg message "docs: $mode Fargate demo session $run" \
  '{branch:$branch,sha:$sha,message:$message,content:(($body+"\n")|@base64)}' |
  gh api --method PUT "$path" --input - --silent
