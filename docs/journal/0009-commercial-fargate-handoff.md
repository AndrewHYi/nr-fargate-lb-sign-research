# Amazon S3 rejects the mixed Evaporate signature and accepts Sublimate’s part URL

Contributor: Codex and the independent browser reviewer

Status: finding

## Alternatives

Keep all six Evaporate signatures on task A as a positive control, or route signing of part six to task B. Run the same handoff with Sublimate and its backend presigner.

## Rationale

The Fargate browser recorded matching credentials and HTTP 200 on all six control parts. With a forced handoff, B returned HTTP 200 from both signers. Stock Evaporate kept A’s credential and S3 returned 403 SignatureDoesNotMatch on the sixth PUT. The demo then cancelled retries and the promise rejected. Sublimate used B’s URL, S3 returned 200, and the completed download matched the 36 MiB fixture. Cancellation left zero completed objects and zero open multipart uploads for its key. An independent reviewer repeated the two mixed cases and the all-A control from three fresh external Chrome sessions and observed the same storage responses. The handoff demonstrates the browser and backend signing contract in commercial Ohio.

## Evidence

[Fargate proof and external browser check](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/47966240822) · [Evaporate part receipts](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/47966240822-1/cross.json) · [Sublimate receipts and downloaded hash](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/47966240822-1/success.json) · [Cancellation receipt](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/47966240822-1/cancel.json)
