# Multipart signing on Fargate

**[Open all eight upload demos on AWS](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/a/sublimate/gallery/)**

[Live session status](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md) · [Before · EvaporateJS source](https://github.com/AndrewHYi/evaporate-fargate-demo) · [After · Sublimate source](https://github.com/AndrewHYi/sublimate-fargate-demo) · [After · Serial Fetch source](https://github.com/AndrewHYi/sublimate-fargate-demo/tree/main/implementations/serial-fetch) · [After · Ferrumist source](https://github.com/AndrewHYi/ferrumist) · [After · EvaporateJS Patched source](https://github.com/AndrewHYi/EvaporateJS/tree/fargate-presigned) · [Sublimate browser library](https://github.com/AndrewHYi/sublimate) · [Uploader setup guides](#uploader-setup-guides) · [Add an implementation](./docs/add-an-implementation.md)

## What happens when a different server signs the last part?

A busy app runs on several servers so they can share the work. Each server can give the browser permission to upload, and each has its own temporary ID. The demos deliberately switch servers for the last part of a file so you can see whether the upload still works. In the logs, the first server is task A and the second is task B. [Why S3 can reject the upload](#why-an-s3-upload-can-fail-when-a-different-server-signs-it)

The live session page lists the public AWS demos and their closing time. Open **Before · EvaporateJS**, select **Part 6**, and click **Upload test image**. Then choose any **After** link in the top navigation and repeat the upload. The Before and After uploaders send `vapor-test-card.bmp` to Amazon S3 in Ohio. It is a 36 MiB bitmap with six numbered color bands.

After a successful upload, click **Open uploaded image in S3**. You can share that direct, read-only S3 link or open it in a private browser window without an AWS account. It works for up to 15 minutes. To try cancellation, select **Cancel after one part uploads** in any **After** demo, then click **Start cancellation demo**. The demo stops as soon as storage accepts a part and discards the unfinished image.

Each byte-inspector tile previews the first 256 bytes of a part. Select it to see the file offset and hex sample. **Request log** shows the signer’s response followed by S3’s response. Expand **Request ID** on a signing response to match it to a Fargate log, or filter the browser console for `[upload trace]`. [CloudWatch walkthrough](./docs/deployment.md#trace-a-demo-request)

## How the AWS demo is set up

The browser makes two kinds of requests. It asks a Node.js server on Fargate for permission to upload a part, then sends the part itself straight to S3. All 36 MiB of the image travel on that second path.

```mermaid
flowchart TB
    accTitle: Network paths for a public upload
    accDescr: The browser reaches two Fargate tasks through API Gateway, a VPC link and an internal load balancer. It uploads the file parts directly to a private S3 bucket.
    browser["Visitor’s browser"]
    api["API Gateway<br/>Public HTTPS endpoint"]
    subgraph vpc["Demo VPC · two Availability Zones"]
        alb["Internal Application Load Balancer"]
        a["First server<br/>Fargate task A"]
        b["Second server<br/>Fargate task B"]
        alb -->|"/a/ routes"| a
        alb -->|"/b/ routes"| b
    end
    bucket[("Private S3 bucket")]
    browser -->|"Page and signing requests"| api
    api -->|"VPC link"| vpc
    browser ==>|"File parts over HTTPS"| bucket
    a -->|"Manage upload and session"| bucket
    b -->|"Read upload state"| bucket
```

API Gateway forwards app requests through a VPC link to the internal load balancer. Behind it, two ECS services each keep one Fargate task running. Each task runs **both** apps in separate containers. The load balancer sends `/a/evaporate/*` to stock EvaporateJS on port 3000 and `/a/sublimate/*` to the server for all the After demos on port 3001. The same paths under `/b/` reach the second task. Both tasks assume the same IAM role, so either can sign an upload. Each gets its own temporary AWS credentials. [CloudFormation template](./infra/proof.yaml)

The S3 bucket blocks public access. Its cross-origin (CORS) rules allow requests from the demo’s origin and expose the `ETag` that S3 returns for each accepted part. In the After demos, task A starts the multipart upload and tells S3 when to complete or abort it. Rehydrate also saves the upload ID and accepted part receipts in the bucket. A 45-minute HttpOnly cookie lets a new tab find that record and send just the missing parts. [Upload and resume API](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/858ee1e08fba596c54b7ffc102464a42f081e265/docs/http-api.md)

### How the stack gets built and checked

The AWS workflow provisions the stack with CloudFormation, builds the two app images and a browser test image from the pinned checkout, and pushes them to Amazon ECR. It runs Chromium in a third, short-lived Fargate task. The test downloads the completed image and compares its SHA-256 with the source. For cancellation, it checks S3 for both a finished object and an open multipart upload. In a private run, Chromium opens the internal load balancer directly. In a public session it uses API Gateway, and a second check exercises the public URL from outside the VPC before the workflow publishes the links. [Deployment and teardown](./docs/deployment.md) · [AWS workflow](./.github/workflows/proof.yml)

To run the same comparison on a laptop, run `./proof/compatible/run.sh --interactive` from a recursive checkout. It starts the two servers and a local MinIO instance, then prints the demo links. [Local setup](./proof/compatible/README.md)

## Why an S3 upload can fail when a different server signs it

Two servers can have permission to upload to the same S3 bucket and still produce signatures that aren’t interchangeable. That matters when a browser gets an access key ID from one server, then asks another server to sign an upload request. Both servers can do their jobs successfully. S3 can still reject the upload.

### What the browser needs to send

An **access key ID** tells AWS which credentials to use when checking a signature. The matching **secret access key** lets its holder sign new requests, which is why a backend that signs on behalf of a browser keeps the secret to itself. Temporary credentials also include a **session token** that must travel with the request. Long-lived IAM user keys use an ID and secret without a session token. [AWS credential fields](https://docs.aws.amazon.com/STS/latest/APIReference/API_Credentials.html) · [IAM user access keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html)

A signature applies to a specific request. Say the browser wants to upload part 3 of `reports/june.pdf`. The signer can bind the signature to the `PUT` method, the bucket and object key, the multipart upload ID, the part number, and a checksum header. Change `partNumber=3` to `partNumber=4` and S3 calculates a different signature. Send different bytes with the original checksum and the checksum check fails. The browser has enough information to upload that part without gaining the ability to sign another one. [How AWS calculates a signature](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html)

### Where the access key ID comes from

Stock EvaporateJS accepts the ID as `aws_key` when the application configures the uploader. There are a few ways to supply it:

| Setup | What happens |
|---|---|
| Fixed ID in the frontend | The application puts the access key **ID** in its frontend configuration. The backend holds the matching **secret**. |
| Fixed ID on the backend | An application endpoint such as `/config` returns the configured ID. The browser uses it the same way. |
| Fargate task role | AWS issues an ID, secret, and session token together for each task’s role session. The backend’s AWS SDK retrieves and reuses that set until it refreshes. Two tasks can share an IAM role and still have different IDs and secrets. |

`/config` is an application choice. EvaporateJS doesn’t fetch it automatically. The application reads the response, passes the ID to EvaporateJS, and supplies the `x-amz-security-token` header when it has temporary credentials. [EvaporateJS setup guide](https://github.com/TTLabs/EvaporateJS/wiki/Quick-Start-Guide) · [ECS task roles](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task-iam-roles.html)

### How a valid signature ends up paired with the wrong ID

Suppose an application runs behind a load balancer:

1. At setup, the browser receives **the first server’s ID and session token**.
2. When a part is ready, EvaporateJS prepares the S3 request and asks the backend to sign it. This request reaches **the second server**, which signs with its own secret and returns a signature.
3. The browser builds the `Authorization` header. It takes the **ID saved at setup** and the **signature it just received**, then sends the `PUT` straight to S3.

S3 starts with the supplied ID. That ID tells it to verify the request using the first server’s credentials. The second server signed it. That’s the mismatch. The same thing can happen on a single server if its credentials rotate between browser setup and signing. [The lines in EvaporateJS that pair the ID and signature](https://github.com/TTLabs/EvaporateJS/blob/2.1.4/evaporate.js#L1686-L1696) · [Upstream report](https://github.com/TTLabs/EvaporateJS/issues/468)

### Two ways to keep the credentials together

**Return a presigned URL for each part.** The browser asks for permission to upload part 3. The backend checks that the part belongs to the caller’s upload, then asks the AWS SDK to sign that `UploadPart` request. The SDK puts the signer’s ID, session token, signature, and expiration into the URL. The browser sends the part bytes to that URL with any required headers. The next part can be signed by another server. If a URL expires before use, the browser can request a fresh one for that part. [S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)

**Return signed headers for each part.** The app can also skip distributing AWS credentials at setup. When the browser requests a signature, the backend chooses its current credentials, signs the exact `PUT`, and returns the matching `Authorization`, date, token, and other required headers. The browser sends those headers to the S3 URL for that part, with `uploadId` and `partNumber` in the query string. It can assemble the header itself if the backend returns every signed field, though that leaves more SigV4 formatting code in the client. One detail matters here: stock EvaporateJS already included the saved session token in the request it asked the backend to sign. Simply appending a new ID and token to the old signer response is too late. [Original reporter’s explanation](https://github.com/TTLabs/EvaporateJS/issues/468#issuecomment-849248957)

The two approaches look similar because both use **AWS Signature Version 4**. One carries authorization in an HTTP header. The other carries it in the URL. The rule is the same in both: **for each S3 request, send the ID and session token that belong to the secret used to sign that request**. [AWS examples of both formats](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-authentication-methods.html)

EvaporateJS’s original design also makes more sense in its historical context. Its 2012 README opens with a practical problem: a large upload fails near the end, and the user has to start over. EvaporateJS put multipart retries in the browser and asked the application to provide a small signing endpoint. AWS announced the developer preview of its browser JavaScript SDK in October 2013. Those dates explain which tools were available at the time. The README documents the signing design without saying whether the authors considered server-side presigned URLs. [Original EvaporateJS README](https://github.com/TTLabs/EvaporateJS/blob/c5b95f64b713cd1bda38923cd99464af4c2ba31c/README.md#L4-L36) · [AWS browser SDK announcement](https://aws.amazon.com/blogs/aws/developer-preview-aws-sdk-for-javascript/)

## Follow the last 6 MiB

For the stock EvaporateJS and Sublimate comparison, A signs parts 1–5 and B signs part 6. The routes force that switch on every run. In the AWS recording, **B returned HTTP 200 in both demos**. The difference shows up on the browser’s next request to S3.

```mermaid
sequenceDiagram
    accTitle: What S3 receives for part six
    accDescr: Stock EvaporateJS pairs the first server’s access key ID with the second server’s signature. S3 rejects it. Sublimate uses the complete link signed by the second server and S3 accepts the same part.
    participant Web as Browser
    participant A as First server (A)
    participant B as Second server (B)
    participant S3 as Amazon S3
    alt Before · stock EvaporateJS
        Web->>B: Sign part 6
        B-->>Web: Signature from B
        Web->>S3: Upload with A’s key ID and B’s signature
        S3-->>Web: 403 SignatureDoesNotMatch
    else After · Sublimate
        Web->>A: Request the upload link for part 6
        A-->>Web: 307 redirect to B
        Web->>B: Follow redirect
        B-->>Web: Signed URL and checksum for part 6
        Web->>S3: Upload using that URL and checksum
        S3-->>Web: 200 OK and ETag
        Web->>A: Finish with all six ETags
        A->>S3: Complete the multipart upload
    end
```

Select **Part 6** in the **Request log** to see what the signing server returned and how S3 responded to the upload. [Stock S3 receipt](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/cross.json) · [Sublimate S3 receipt](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/48142618958-1/success.json)

## Try the take-home

Can your browser finish an upload when a different server signs the last part? Fork **Seep** and build the uploader one method at a time. Start by slicing a file, run its focused test, then work through signing, storage, completion and cancellation. The assignment PR runs the same browser tests for everyone. Once yours passes, a second PR adds that exact commit to the demo site. Open **Candidate implementations** in the top navigation to run a submission, see the bytes it uploaded, or inspect its source and test results. During a live session, the **Open all upload demos** link takes you to one AWS menu for the S3 demos and Seep. Seep checks the same image with a signing and storage simulator inside your tab. The GitHub Pages copy also runs between sessions. [Take the assignment](https://github.com/AndrewHYi/seep) · [Set up either completed Seep implementation](./docs/seep-reference-setup.md) · [Between sessions, run Seep on GitHub Pages](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html)

## Test another uploader

**Every S3 demo uploads the same test image, including stock EvaporateJS and the patched fork.** The browser proof hashes the visible source preview for every scenario, including failed and cancelled uploads. On every successful upload it also checks that the shared S3 link returns those exact bytes. [Original four demo image hashes](./docs/evidence/48136619723-1/public-image-check.json) · [Patched fork image hash and S3 readback](./docs/evidence/48159020671-1/evaporate-patched/public-walkthrough.json)

<a id="adopting-the-evaporatejs-patch"></a>

### The backend change every After demo uses

**All five After demos use the same Fargate backend.** The Before demo’s signing handler returns a signature string. To use a presigned URL for each part, implement these four routes. [Before signing handler](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/34294487c1ad7d575ea3a16e2ec88a2aa38cdf20/server/signer.js#L65-L104)

1. `/start` opens a multipart upload in S3 and gives the browser the upload ID and object key.
2. `/sign` returns a complete presigned S3 URL and checksum for each requested part. Each URL in this demo is valid for up to 120 seconds.
3. `/complete` finishes the upload using the receipts (ETags) S3 returned for the parts.
4. `/abort` tells S3 to discard the unfinished upload when the user cancels. [After upload handler](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/d7c44a113067ac76e491a40ad10937bf7c1c3830/server/uploads.js#L70-L174)

### Uploader setup guides

Choose an uploader below to install it and connect it to your signing service. Pass the base URL for the four routes above to the uploader. Rehydrate uses two more routes to save part receipts and resume the same upload in a new tab. The demo's package manifest lists the exact Git revisions it installs. [Demo package manifest](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/package.json) · [Rehydrate checkpoint protocol](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/docs/http-api.md#rehydrate-checkpoints)

To reproduce the **Before** case, use stock EvaporateJS 2.1.4 and its signature-only endpoint. The **Seep** take-home exercises the four After routes with a browser-local simulator. [Stock EvaporateJS setup](https://github.com/TTLabs/EvaporateJS/tree/2.1.4#installation) · [Seep starter setup](https://github.com/AndrewHYi/seep#get-started) · [Install either completed Seep implementation](./docs/seep-reference-setup.md)

| Demo and setup guide | What it demonstrates | How the browser sends the parts |
| --- | --- | --- |
| [After · Sublimate](https://github.com/AndrewHYi/sublimate)<br>[Install and upload](https://github.com/AndrewHYi/sublimate#install) | S3 accepts part 6 after the same signer handoff that fails with EvaporateJS. | Requests up to five URLs at once, uploads up to five parts in parallel with XHR, and retries transient failures. |
| [After · Serial Fetch](https://github.com/AndrewHYi/sublimate-fargate-demo/tree/main/implementations/serial-fetch)<br>[Run or use the in-tree module](https://github.com/AndrewHYi/sublimate-fargate-demo/tree/main/implementations/serial-fetch#set-up-serial-fetch) | A separately written uploader can use the same signing API and pass the same tests. | Requests one URL, uploads that part with native `fetch()`, and waits for S3 before requesting the next. Each part gets one attempt. |
| [After · Ferrumist](https://github.com/AndrewHYi/ferrumist)<br>[Install and initialize the Wasm uploader](https://github.com/AndrewHYi/ferrumist#install) | A Rust/WebAssembly dependency can drive the upload using the same signing API. | Rust requests URLs in pairs and sends each part with browser fetch. In the trace, task A signs parts 1–4 and B signs parts 5–6. |
| [After · EvaporateJS Patched](https://github.com/AndrewHYi/EvaporateJS/tree/fargate-presigned)<br>[Install and configure the fork](https://github.com/AndrewHYi/EvaporateJS/tree/fargate-presigned#install-the-fork) | Runs the EvaporateJS 2.1.4 upload engine with server-issued part URLs. | Evaporate slices the file, schedules up to two parts at once in this demo, and sends each slice with its native XHR and the checksum from the signing task. |
| [After · Rehydrate](https://github.com/AndrewHYi/rehydrate)<br>[Install, upload and resume](https://github.com/AndrewHYi/rehydrate#install) | Resume one multipart upload in a new tab after saving 30 MiB. | The first tab checkpoints five ETags. The new tab uses task B’s URL to upload the last 6 MiB. |

Open an uploader from the live session index or an app’s top navigation. Each new uploader must have its own open-source GitHub package, tests and CI/CD. The host pins a reviewed commit. Each must ship a working **After** demo, pass the shared upload, cancellation, denied-PUT and security checks, and provide public Fargate verification. The passing case checks the downloaded file’s SHA-256. The cancellation case checks that storage has no completed object or open multipart upload for that key. [Add a module and demo](./docs/add-an-implementation.md) · [Required module QA](./docs/add-an-implementation.md#required-module-qa)

Ferrumist is an independent npm dependency installed from its public Git repository at a full commit SHA. Its own CI compiles the Wasm, compares the distributed bytes, and tests the package in Chromium and Firefox. The demo repository pins the dependency. The parent repository deploys the demos to Fargate and runs the S3 comparison. [Ferrumist source and install guide](https://github.com/AndrewHYi/ferrumist) · [Ferrumist package CI](https://github.com/AndrewHYi/ferrumist/actions/workflows/ci.yml) · [Demo dependency pin](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/package.json) · [Fargate deployment and proof](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/workflows/proof.yml)

### Using that backend with EvaporateJS

Set `multipartEndpoint` in `Evaporate.create()` to the base URL of the backend above. The patched fork calls the four routes and uses each returned URL to upload the corresponding part. [Demo configuration](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/d7c44a113067ac76e491a40ad10937bf7c1c3830/implementations/evaporate-patched/index.js#L5-L12) · [Backend endpoint contract](https://github.com/AndrewHYi/EvaporateJS/blob/fargate-presigned/README.md#implement-the-endpoint)

To compare the behavior, run **Before · EvaporateJS**, then **After · EvaporateJS Patched**. Callers still use `Evaporate.create()`, `add()` and `cancel()`. Presigned mode supports uploads within one browser session. Pause, resume and cross-reload recovery use the upstream signer mode. [Changes from upstream 2.1.4](https://github.com/AndrewHYi/EvaporateJS/compare/f9e103891f280e637dbc6e3d51dc5db7dcb8209b...19b4d6cc6465c78ac4d0101b38cf7adcd0460bac)

## Recordings and S3 results

| Demo | What happens when the load balancer switches to B | Commercial AWS recording and evidence |
| --- | --- | --- |
| [Before · EvaporateJS](https://github.com/AndrewHYi/evaporate-fargate-demo) | In stock version 2.1.4, B signs successfully. The browser combines B’s signature with A’s credential. S3 rejects part 6 with HTTP 403 `SignatureDoesNotMatch`. The page shows **5 of 6 parts**. | [Recording](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/cross.webm) · [S3 responses](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/cross.json) |
| [After · Sublimate](https://github.com/AndrewHYi/sublimate-fargate-demo) | The backend on each task returns a complete presigned part URL and its signed checksum header. S3 accepts B’s part with HTTP 200, the upload completes, and the downloaded file matches the original SHA-256. | [Recording](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/48142618958-1/success.webm) · [S3 responses and hash](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/recordings/48142618958-1/success.json) |
| [After · Serial Fetch](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/6c0b894f3e05341e3c1316dc7edbc06d8b5b0f2d/implementations/serial-fetch/index.js) | Native fetch uploads the six parts in order. S3 accepts B’s part 6, the downloaded file matches the fixture, and a separate cancellation leaves zero objects and zero unfinished uploads. | [Upload receipt](./docs/evidence/48142618958-1/serial-fetch/success.json) · [Cancellation receipt](./docs/evidence/48142618958-1/serial-fetch/cancel.json) · [Eight-case AWS workflow](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48142618958) |
| [After · Ferrumist](https://github.com/AndrewHYi/ferrumist/tree/76ae44b253f746ed008d9fdb79b940effa0d8c5c) | Rust requests part URLs in pairs. S3 accepted both B-signed parts (5 and 6), and a fresh visitor opened the 36 MiB test card directly from S3 and its SHA-256 matched the source. Cancelling after part 1 left zero objects and zero unfinished uploads for that key. | [Upload receipt](./docs/evidence/48142618958-1/ferrumist/success.json) · [Cancellation receipt](./docs/evidence/48142618958-1/ferrumist/cancel.json) · [Eight-case AWS workflow](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48142618958) |
| [After · EvaporateJS Patched](https://github.com/AndrewHYi/EvaporateJS/tree/19b4d6cc6465c78ac4d0101b38cf7adcd0460bac) | Stock received a 403 on B’s part 6. The fork sent B’s exact URL with Evaporate’s native XHR and received a 200 on all six PUTs. A fresh browser opened the S3 image and verified its SHA-256. Cancelling a separate upload after part 1 aborted it before completion. | [Fargate recording](./docs/evidence/48159020671-1/evaporate-patched/success.webm) · [Public comparison, image hash and cancellation](./docs/evidence/48159020671-1/evaporate-patched/public-walkthrough.json) · [AWS verification](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48159020671) |

Stock Evaporate also completed all six parts when A signed throughout. The fixed demo changes the browser dependency and the server signing response together. The handoff is deliberate so every visitor can repeat it. [All-A control](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/main/recordings/48142618958-1/control.json) · [AWS proof run](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48142618958) · [Upstream report](https://github.com/TTLabs/EvaporateJS/issues/468) · [Local MinIO replay](./proof/compatible/README.md)

## Session cleanup and cost

S3 has one-day rules for expiring objects and aborting incomplete multipart uploads. Fargate task logs have one-day retention. At the published deadline AWS closes the demo, then the scheduled cleanup empties the bucket and verifies deletion of the session stack and its resources. The sandbox has a $20 monthly budget with email alerts and a shutdown trigger above $15 of reported spend. AWS billing delays can allow charges to exceed $20. [Budget and shutdown](./docs/deployment.md#shut-down-a-public-session-on-a-budget-alert) · [Run or verify cleanup](./docs/deployment.md#clean-up-an-interrupted-run)

When the project ends, the account operator can remove the reusable deployment roles and approved-template bucket. [Project retirement guide](./docs/retirement.md)
