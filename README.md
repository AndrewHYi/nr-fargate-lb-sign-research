# Multipart signing on Fargate

**[Run the live demos](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md)** · [Before · EvaporateJS source](https://github.com/AndrewHYi/evaporate-fargate-demo) · [After · Sublimate source](https://github.com/AndrewHYi/sublimate-fargate-demo) · [After · Serial Fetch source](https://github.com/AndrewHYi/sublimate-fargate-demo/tree/main/implementations/serial-fetch) · [After · Ferrumist source](https://github.com/AndrewHYi/ferrumist) · [Sublimate browser library](https://github.com/AndrewHYi/sublimate) · [Add an implementation](./docs/add-an-implementation.md)

## Try the signer handoff

The live session page lists the public AWS demos and their closing time. Open **Before · EvaporateJS**, select **Part 6**, and click **Upload test image**. Then choose any **After** link in the top navigation and repeat the upload. Every demo uploads `vapor-test-card.bmp` to Amazon S3 in Ohio. It is a 36 MiB bitmap with six numbered color bands. The internal load balancer routes signing requests to Fargate task A or B. Task B signs part 6 in every handoff case. The tasks share an IAM role and receive distinct temporary credentials.

After a successful upload, click **Open uploaded image in S3**. You can share that direct, read-only S3 link or open it in a private browser window without an AWS account. It works for up to 15 minutes. Failed and cancelled uploads leave no image link.

Each byte-inspector tile previews the first 256 bytes of a part. Select it to see the file offset and hex sample. **Developer trace** shows the signer’s response followed by S3’s response. Expand **Request ID** on a signing response to match it to a Fargate log, or filter the browser console for `[upload trace]`. [CloudWatch walkthrough](./docs/deployment.md#trace-a-demo-request)

## Test another uploader

**EvaporateJS, Sublimate, Serial Fetch, and Ferrumist all use the identical test image.** The browser proof hashes the visible source preview for every scenario, including failed and cancelled uploads. On every successful upload it also checks that the shared S3 link returns those exact bytes. [Four public preview hashes and anonymous S3 readback](./docs/evidence/48136619723-1/public-image-check.json)

**Before** identifies stock EvaporateJS, which combines task A’s credentials with task B’s signature when the signer changes. **After** identifies every uploader using the fixed signing API. Each task returns a complete presigned S3 URL with its own credentials and signature. When task B signs part 6, the browser uses B’s URL and S3 accepts the part.

| Demo | What it demonstrates | How the browser sends the parts |
| --- | --- | --- |
| After · Sublimate | S3 accepts part 6 after the same signer handoff that fails with EvaporateJS. | Requests up to five URLs at once, uploads up to five parts in parallel with XHR, and retries transient failures. |
| After · Serial Fetch | A separately written uploader can use the same signing API and pass the same tests. | Requests one URL, uploads that part with native `fetch()`, and waits for S3 before requesting the next. Each part gets one attempt. |
| After · Ferrumist | A Rust/WebAssembly dependency can drive the upload using the same signing API. | Rust requests URLs in pairs and sends each part with browser fetch. In the trace, task A signs parts 1–4 and B signs parts 5–6. |

Open an uploader from the live session index or an app’s top navigation. Each new uploader must ship a working **After** demo, pass the shared upload, cancellation, denied-PUT and security checks, and provide public Fargate verification. The passing case checks the downloaded file’s SHA-256. The cancellation case checks that storage has no completed object or open multipart upload for that key. [Add a module and demo](./docs/add-an-implementation.md) · [Required module QA](./docs/add-an-implementation.md#required-module-qa)

Ferrumist is an independent npm dependency installed from its public Git repository at a full commit SHA. Its own CI compiles the Wasm, compares the distributed bytes, and tests the package in Chromium and Firefox. The demo repository pins the dependency. The parent repository deploys the demos to Fargate and runs the S3 comparison. [Ferrumist source and install guide](https://github.com/AndrewHYi/ferrumist) · [Ferrumist package CI](https://github.com/AndrewHYi/ferrumist/actions/workflows/ci.yml) · [Demo dependency pin](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/package.json) · [Fargate deployment and proof](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/workflows/proof.yml)

## Recordings and S3 results

| Demo | What happens when the load balancer switches to B | Commercial AWS recording and evidence |
| --- | --- | --- |
| [Before · EvaporateJS](https://github.com/AndrewHYi/evaporate-fargate-demo) | In stock version 2.1.4, B signs successfully. The browser combines B’s signature with A’s credential. S3 rejects part 6 with HTTP 403 `SignatureDoesNotMatch`. The page shows **5 of 6 parts**. | [Recording](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/cross.webm) · [S3 responses](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/cross.json) |
| [After · Sublimate](https://github.com/AndrewHYi/sublimate-fargate-demo) | The backend on each task returns a complete presigned part URL and its signed checksum header. S3 accepts B’s part with HTTP 200, the upload completes, and the downloaded file matches the original SHA-256. | [Recording](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/48142618958-1/success.webm) · [S3 responses and hash](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/48142618958-1/success.json) |
| [After · Serial Fetch](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/6c0b894f3e05341e3c1316dc7edbc06d8b5b0f2d/implementations/serial-fetch/index.js) | Native fetch uploads the six parts in order. S3 accepts B’s part 6, the downloaded file matches the fixture, and a separate cancellation leaves zero objects and zero unfinished uploads. | [Upload receipt](./docs/evidence/48142618958-1/serial-fetch/success.json) · [Cancellation receipt](./docs/evidence/48142618958-1/serial-fetch/cancel.json) · [Eight-case AWS workflow](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48142618958) |
| [After · Ferrumist](https://github.com/AndrewHYi/ferrumist/tree/76ae44b253f746ed008d9fdb79b940effa0d8c5c) | Rust requests part URLs in pairs. S3 accepted both B-signed parts (5 and 6), and a fresh visitor opened the 36 MiB test card directly from S3 and its SHA-256 matched the source. Cancelling after part 1 left zero objects and zero unfinished uploads for that key. | [Upload receipt](./docs/evidence/48142618958-1/ferrumist/success.json) · [Cancellation receipt](./docs/evidence/48142618958-1/ferrumist/cancel.json) · [Eight-case AWS workflow](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48142618958) |

Stock Evaporate also completed all six parts when A signed throughout. The fixed demo changes the browser dependency and the server signing response together. The handoff is deliberate so every visitor can repeat it. [All-A control](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/control.json) · [AWS proof run](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48142618958) · [Upstream report](https://github.com/TTLabs/EvaporateJS/issues/468) · [Local MinIO replay](./proof/compatible/README.md)

## Session cleanup and cost

S3 has one-day rules for expiring objects and aborting incomplete multipart uploads. Fargate task logs have one-day retention. At the published deadline AWS closes the demo, then the scheduled cleanup empties the bucket and verifies deletion of the session stack and its resources. The sandbox has a $20 monthly budget with email alerts and a shutdown trigger above $15 of reported spend. AWS billing delays can allow charges to exceed $20. [Budget and shutdown](./docs/deployment.md#shut-down-a-public-session-on-a-budget-alert) · [Run or verify cleanup](./docs/deployment.md#clean-up-an-interrupted-run)

When the project ends, the account operator can remove the reusable deployment roles and approved-template bucket. [Project retirement guide](./docs/retirement.md)
