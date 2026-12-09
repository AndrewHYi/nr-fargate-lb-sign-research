# Reproduce the signing handoff on your machine

Test uploaders with the same 36 MiB bitmap. Its six numbered color bands correspond to the six upload parts. In the two baseline handoff cases, A signs parts 1–5 and B signs part 6. Other implementations can request parts in different batches. The question is what storage does with the sixth PUT. Chromium, the two signing tasks and MinIO all run locally. AWS credentials and an AWS deployment are unnecessary.

## 1. Clone the experiment

Use macOS or Linux with Git, Node.js 22 or newer, npm, Bash and curl. The launcher downloads the dependencies and a checksum-verified MinIO binary. Recording a run also downloads Chromium. A recursive clone includes both demos and the pinned browser library.

```sh
work=$(mktemp -d)
git clone --recurse-submodules https://github.com/AndrewHYi/nr-fargate-lb-sign-research.git "$work/research"
cd "$work/research"
```

If you already cloned the parent, run `git submodule update --init --recursive` there. On Linux, if Playwright reports missing system libraries, run `npm ci --prefix proof` followed by `(cd proof && npx --no-install playwright install-deps chromium)`.

## 2. Run the interactive demos

From the recursive checkout, start the two Node signers and local MinIO:

```sh
./proof/compatible/run.sh --interactive
```

Each registered implementation appears as **After ·** followed by its display name in the app navigation and the launcher output. Their success and cancellation receipts are written under `experiments/<id>/` in recording mode. [Add a module and demo](../../docs/add-an-implementation.md)

Keep the terminal running. Open the links it prints in Chrome, Firefox or a Chromium-based browser. The source preview shows `vapor-test-card.bmp` before uploading. Each click on **Upload test image** creates a fresh upload.

1. [Before · EvaporateJS](http://127.0.0.1:4173/a/evaporate/?scenario=cross). Click **Upload test image**. Five parts succeed, then the page shows that the browser used the first server’s ID with the second server’s signature. MinIO rejects part 6 with HTTP 403 `SignatureDoesNotMatch`.
2. [After · Sublimate](http://127.0.0.1:4173/a/sublimate/?scenario=success). Click **Upload test image**. The second server’s **Parts uploaded** column shows part 6, progress reaches 100%, and the upload promise resolves.
3. Choose [After · Serial Fetch](http://127.0.0.1:4173/a/sublimate/?scenario=success&implementation=serial-fetch), [After · Ferrumist](http://127.0.0.1:4173/a/sublimate/?scenario=success&implementation=ferrumist), or [After · EvaporateJS Patched](http://127.0.0.1:4173/a/sublimate/?scenario=success&implementation=evaporate-patched) to repeat the handoff with a different browser uploader.
4. Open **After · Rehydrate** and select **Upload five parts and pause**. Close the tab after it reports 30 MiB saved. Open the same link in a new tab in the same browser and click **Resume last 6 MiB**. The second server signs the remaining part. [Local Rehydrate demo](http://127.0.0.1:4173/a/sublimate/?scenario=success&implementation=rehydrate)
5. Open the uploaded-image link in the completed demo to inspect the test card served by MinIO. For the all-A control, return to Evaporate, choose **One server signs every part**, upload again and open its result. Failed and cancelled uploads have no result link.
6. In any **After** demo, select **Cancel after one part uploads** and click **Start cancellation demo**. Watch for the cancellation message below the progress bar. The app discards the unfinished image automatically.

These URLs connect to the machine running the launcher. The browser connects directly to loopback and needs no flags. To use another port, run `DEMO_PORT=4174 ./proof/compatible/run.sh --interactive` and use the printed URLs. Press Ctrl+C to shut down the signers and remove temporary storage. For long sessions, the launcher resets its temporary storage and credentials every 11 hours.

For a new module, run the [required QA gate](../../docs/add-an-implementation.md#required-module-qa) with `--qa` to include all security and browser checks.

## 3. Record the full comparison

```sh
results=$(mktemp -d)/recordings
HEADED=1 ./proof/compatible/run.sh "$results"
```

The runner clicks **Upload test image** in each scenario and **Cancel** in each cancellation case. It closes the browser when finished. For a headless machine, omit `HEADED=1`. Each run needs a fresh output directory. It writes one WebM and one JSON receipt for every case. The four baseline cases plus two per registered implementation currently produce ten of each.

The patched EvaporateJS run records task B’s accepted sixth PUT and a matching 36 MiB download. A separate run cancels after the first accepted PUT and checks the object and open-upload counts. [MinIO upload receipt](../../docs/evidence/48158162210-1/evaporate-patched/success.json) · [MinIO cancellation receipt](../../docs/evidence/48158162210-1/evaporate-patched/cancel.json) · [CI recordings and receipts](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/48158162210/artifacts/16214897580)

Watch for **“cross verified: failed”** in the terminal. This is the expected outcome for stock Evaporate after MinIO rejects the sixth PUT. The full run succeeds when all four baseline scenarios and both scenarios for each registered candidate match their expected results.

## 4. Compare the sixth PUT

Play `cross.webm` and `success.webm` from the results directory. On macOS, `open "$results"` opens it in Finder. In the first recording, look for the browser credential from A, signer B and the 83% progress bar. In the second, look for part 6 in the second server’s **Parts uploaded** column and the resolved upload promise.

Open the JSON receipts in a text editor or use `jq` to read the exact responses:

```sh
jq '.scenario, (.parts[] | select(.partNumber == 6))' "$results/cross.json" "$results/success.json"
jq '{downloadedBytes, downloadedSha256, fixtureSha256, image}' "$results/success.json"
jq '{uploadPromise, abortHttpStatus, completedObjects, remainingMultipartUploads}' "$results/cancel.json"
```

Both part-six signers return HTTP 200. Evaporate keeps A’s credentials, so MinIO rejects B’s signature with HTTP 403. Sublimate sends the complete presigned URL from B, so MinIO accepts the PUT with HTTP 200. The browser and backend signing contract change together.

## 5. Check the controls

| Scenario | What the runner verifies |
| --- | --- |
| `control` | Stock Evaporate uses task A's configuration and signatures. All six parts return 200 and the downloaded 36 MiB object matches the fixture. |
| `cross` | The same browser credentials and five A-signed parts work. The proxy routes signing for part six to B. The signer returns 200, then MinIO rejects the PUT with 403 and `SignatureDoesNotMatch`. The promise rejects and cleanup leaves zero objects and multipart uploads for that key. |
| `success` | Sublimate uses the complete URLs issued by A for parts one through five and B for part six. MinIO accepts all six PUTs. The browser completes the upload and the same downloaded file matches the fixture. |
| `cancel` | After part one succeeds, Playwright holds the other PUTs while it clicks Cancel. The upload promise rejects, the backend aborts, and storage lists zero objects and multipart uploads for that key. |

Compare your results with the [independent review and its receipts](../../docs/journal/0004-independent-replay.md).

## How the experiment works

In the Evaporate client, follow `aws_key`, `x-amz-security-token` and the signature returned by `customAuthMethod`. In the Sublimate backend, the `sign` action returns the entire URL for each requested part. The browser PUTs the bytes to that URL. [Evaporate client](https://github.com/AndrewHYi/evaporate-fargate-demo/blob/4f88bb9b0a4f0ef69553ca260938e06a0d700c6c/web/main.js) · [Sublimate backend](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/54c1d53d703c8dd3c17a1f3a6c3de0c2793a7d75/server/uploads.js)

The app reverse proxy dispatches HTTP requests to two independent Node processes. Both run the existing demo handlers and use distinct MinIO STS sessions with the same bucket policy. The stock browser's access key ID and session token are checked against task A's configuration for every PUT. After MinIO returns the 403, the Evaporate demo explicitly cancels the upload to stop stock retries. The rejected promise and cleanup follow that cancellation. Each Sublimate PUT is matched to the exact presigned URL issued by a task, and the two sets of temporary credentials are compared in memory.

Sublimate sends the signed SHA-256 header on each part directly from the browser. MinIO verifies the part signatures and checksums. Stock Evaporate signs the virtual hostname without a port. During recording, Chromium maps that hostname to the adapter socket. In interactive mode a regular browser sends the virtual hostname with the adapter port. The adapter removes that local port from the stock Host header before forwarding the request to MinIO. In both modes MinIO receives the hostname Evaporate signed.

For every completed upload, the runner downloads the object independently through the S3 API. A fresh browser reads the displayed signed link without session cookies, verifies the inline filename and MIME type, and decodes and hashes those same bytes. The image receipt records the resulting 4,096 × 3,071 dimensions and the SHA-256 `0efe12a4597c32a36b44e2492a93da121a4bf23c70ea9d8269341334d785636b` for 37,748,736 bytes. The signed URL stays in memory. The runner removes the temporary bucket, disk data and test processes on exit. The MinIO binary stays in the user's cache and its release SHA-256 is rechecked on each run. [Upstream release and binary digests](https://github.com/minio/minio/releases/tag/RELEASE.2025-09-07T16-13-09Z) · [MinIO STS AssumeRole](https://github.com/minio/minio/blob/RELEASE.2025-09-07T16-13-09Z/docs/sts/assume-role.md).

These recordings establish the behavior of the published libraries against a local S3-compatible verifier. The commercial AWS workflow exercises the deployed ALB, Fargate role credentials and Amazon S3. [AWS proof deployment](../../docs/deployment.md).
