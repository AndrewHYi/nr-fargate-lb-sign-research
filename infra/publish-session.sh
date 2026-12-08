#!/usr/bin/env bash
# Publish only the session's public URLs. A cleanup retry must not overwrite a newer run.
set -euo pipefail
mode=${1:?expected open or close}
run=${2:?expected original run ID and attempt}
[[ $run =~ ^[1-9][0-9]*-[1-9][0-9]*$ ]] || { echo 'Invalid run ID' >&2; exit 2; }
repo=AndrewHYi/nr-fargate-lb-sign-research
branch=live-fargate
path="repos/$repo/contents/README.md"
workflow="https://github.com/$repo/actions/runs/${run%-*}/attempts/${run##*-}"
current=$(gh api "$path?ref=$branch")
sha=$(jq -er .sha <<< "$current")
case $mode in
  open)
    origin=${3:?expected a verified public origin}
    [[ $origin =~ ^https://[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com$ ]] || exit 2
    until_utc=$(date -u --date='+1 hour' '+%Y-%m-%d %H:%M UTC')
    content=$(cat <<MARKDOWN
<!-- public-fargate:$run -->
# Live Fargate upload demos

**Viewing window ends around $until_utc.** Open each app and click **Upload fixture**. Each click sends a fresh 36 MiB file to Amazon S3.

1. [Before · Stock EvaporateJS]($origin/a/evaporate/?scenario=cross). Watch task B sign part 6 and S3 reject the PUT.
2. [After · Sublimate]($origin/a/sublimate/?scenario=success). Watch S3 accept task B’s sixth part and the upload complete.

[Open the AWS demo menu]($origin/) · [Verification and teardown]($workflow)
MARKDOWN
)
    ;;
  close)
    marker=$(jq -r '.content | gsub("\\s"; "") | @base64d | split("\n")[0]' <<< "$current")
    [[ $marker == "<!-- public-fargate:$run -->" ]] || exit 0
    content=$(cat <<MARKDOWN
# Live Fargate upload demos

**The public viewing window is closed.** Verified sessions publish two clickable AWS demo links here.

[Last session and cleanup]($workflow) · [How to open a session](https://github.com/$repo/blob/main/docs/deployment.md#open-the-two-live-demos-on-the-internet)
MARKDOWN
)
    ;;
  *) echo 'Expected open or close' >&2; exit 2 ;;
esac
jq -n --arg branch "$branch" --arg sha "$sha" --arg body "$content" --arg message "docs: $mode Fargate demo session $run" \
  '{branch:$branch,sha:$sha,message:$message,content:(($body+"\n")|@base64)}' |
  gh api --method PUT "$path" --input - --silent
