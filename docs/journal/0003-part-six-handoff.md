# Part six across two temporary sessions

Contributor: Fargate signing research

Status: finding

## Alternatives

Keep one signer throughout as a control, or switch both mixed runs to B at the same part. A scripted HTTP error can exercise the UI. A storage service that checks the signature can also test the cause.

## Rationale

With two real MinIO STS sessions, the control completed. Stock Evaporate kept A's credential for a part signed by B. B returned HTTP 200 and MinIO returned 403 SignatureDoesNotMatch on that PUT. Sublimate used B's complete URL, received 200 and downloaded 37,748,736 bytes matching the fixture. This is local MinIO evidence. The companion Fargate workflow still needs an AWS sandbox role.

## Evidence

[Evaporate part receipts](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/c7f7a67ef83004887d3283bc640a70149cd287b8/recordings/minio/cross.json) · [Sublimate part receipts and SHA-256](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/54c1d53d703c8dd3c17a1f3a6c3de0c2793a7d75/recordings/minio/success.json)
