# Multipart signing on Fargate

Two Fargate tasks can assume the same IAM role and receive different temporary credentials. Stock EvaporateJS configures the browser with one task's access key ID and session token, then requests a signature for each S3 operation. When another task signs a part, S3 can receive a signature and a credential from different sessions. [Upstream report](https://github.com/TTLabs/EvaporateJS/issues/468)

Sublimate asks the backend for complete, short-lived part URLs. Each signing task supplies its own matching credential and signature. The browser uploads parts directly to S3 and sends the ordered ETags to the backend for completion. [Browser package](https://github.com/AndrewHYi/sublimate)

| Demo | Commercial AWS recordings |
| --- | --- |
| [Stock EvaporateJS](https://github.com/AndrewHYi/evaporate-fargate-demo) compares signing on task A throughout with signing a part on task B. | [Control and cross-task runs](https://github.com/AndrewHYi/evaporate-fargate-demo/tree/main/recordings) |
| [Sublimate](https://github.com/AndrewHYi/sublimate-fargate-demo) uses both signing tasks, verifies the downloaded object's SHA-256, and exercises cancellation. | [Completion and cancellation runs](https://github.com/AndrewHYi/sublimate-fargate-demo/tree/main/recordings) |

The first commercial AWS recordings are pending.
