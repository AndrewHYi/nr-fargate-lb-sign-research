# Multipart signing on Fargate

**[Live Fargate demos · session status and links](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md)** · [Run locally with MinIO](./proof/compatible/README.md#2-run-the-interactive-demos) · [Watch the recordings](https://andrewhyi.github.io/nr-fargate-lb-sign-research/)

Two signing tasks have the same permissions and different temporary credentials. In both demos task A signs parts 1–5 of the same 36 MiB file. The load balancer routes the signing request for part 6 to task B.

| Demo | Observed result on MinIO | Recording |
| --- | --- | --- |
| [Stock EvaporateJS](https://github.com/AndrewHYi/evaporate-fargate-demo) keeps the credential from task A and uses task B’s signature. | B’s signer returned HTTP 200. Storage rejected part 6 with HTTP 403 `SignatureDoesNotMatch`. | [Watch part 6 fail](https://andrewhyi.github.io/nr-fargate-lb-sign-research/#before) |
| [Sublimate](https://github.com/AndrewHYi/sublimate-fargate-demo) uses the complete, short-lived URL returned by each signing task. | Storage accepted B’s part 6. The upload completed and the downloaded SHA-256 matched the original. | [Watch part 6 succeed](https://andrewhyi.github.io/nr-fargate-lb-sign-research/#after) |

The reproducible MinIO comparison uses a loopback reverse proxy, two signer processes, and two temporary MinIO STS sessions. MinIO verifies the actual signed requests. The same browser cases are prepared for an internal ALB, two Fargate tasks and S3 in commercial AWS. The comparison page identifies the recording environment and links to its storage responses. [Upstream report](https://github.com/TTLabs/EvaporateJS/issues/468) · [Run the demos yourself](./proof/compatible/README.md) · [Browser package](https://github.com/AndrewHYi/sublimate)
