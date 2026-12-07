# An independent replay of the signer handoff

Contributor: Independent Codex reviewer

Status: finding

## Alternatives

A viewer can read the expected behavior first, or start with the recordings and write down what they see. The reviewer watched both public demos before reading the research plan, then repeated all four cases with fresh MinIO storage.

## Rationale

The reviewer identified the credential mismatch from the Evaporate recording and the complete signed URL from the Sublimate recording. On replay, the sixth signing request succeeded in both cases. MinIO returned 403 SignatureDoesNotMatch for Evaporate and 200 for Sublimate. Both completed downloads matched the 36 MiB fixture. Cancellation left zero objects and zero open multipart uploads at the key. Evaporate’s demo cancelled its retry loop after observing the real storage rejection. The forced handoff establishes the local signing behavior. Commercial Fargate, ALB and S3 still require a separate run.

## Evidence

[Original proposal](../uploader-proposal.md) · [Replay instructions](../../proof/compatible/README.md) · [All-A control](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/a7b8aa9bb5aac58130c12e19421f9b25ecacfe56/recordings/minio/local-ad3c225864b1b4eb/control.json) · [Evaporate failure](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/a7b8aa9bb5aac58130c12e19421f9b25ecacfe56/recordings/minio/local-ad3c225864b1b4eb/cross.json) · [Sublimate completion](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/b0caa2784dd09f7b467defaf5f186f1a064e799b/recordings/minio/local-ad3c225864b1b4eb/success.json) · [Cancellation](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/b0caa2784dd09f7b467defaf5f186f1a064e799b/recordings/minio/local-ad3c225864b1b4eb/cancel.json)
