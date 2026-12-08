# Add an uploader implementation and demo

Every registered uploader gets its own browser demo, fixture inspector, developer trace, and two integration cases. **Before · EvaporateJS** shows S3 rejecting part 6 when the signer changes. Every **After** demo exercises the same signing fix. The browser uses the complete S3 URL issued by the signing task, keeping that task’s credentials and signature together.

**After · Serial Fetch** shows what changes when you supply your own uploader. It uses the same signing API, Fargate tasks, and fixture as **After · Sublimate**. Sublimate batches URL requests, uploads up to five parts concurrently with XHR, and retries transient failures. Serial Fetch requests and uploads one part at a time with native `fetch()`, making one attempt per part. The harness tests the same successful handoff and cancellation for both.

**After · Ferrumist** is a worked example of registering a packaged class. Its entry re-exports a separate npm dependency installed from GitHub at a full commit SHA. The demo manifest and lockfile record the dependency, so a clean checkout builds it with `npm ci`. The package embeds Rust-compiled Wasm in a single lazy-loaded browser module, so the existing receipt digest covers the JavaScript adapter and Wasm together. Rust requests signed URLs from the same backend in batches of two and uploads parts sequentially. [Ferrumist package and rebuild guide](https://github.com/AndrewHYi/ferrumist)

## Start with a module

Use a recursive checkout of this repository and Node 24. Make the change in the Sublimate demo submodule. From the parent root:

```sh
git -C demos/sublimate switch -c feat/team-uploader
node demos/sublimate/scripts/add-implementation.mjs team-uploader "Team uploader"
```

This creates `demos/sublimate/implementations/team-uploader/index.js` and registers its ID and display name in `implementations/catalog.json`. Supply the bare display name, such as `Team uploader`. The session index, app navigation and local launcher automatically display **After · Team uploader**. The starter is an editable copy of Serial Fetch. Replace its internals with the solution you want to measure. A passing run of the unmodified starter measures Serial Fetch again.

To use a class from an existing package, install it in the demo host, then give the generator its import specifier and exported name. For example, if your package exports a class named `Uploader`:

```sh
npm install --prefix demos/sublimate @your-team/uploader
node demos/sublimate/scripts/add-implementation.mjs team-uploader "Team uploader" @your-team/uploader Uploader
```

Choose one of the two commands that registers `team-uploader`. Omit the exported name for a default export. For a local adapter, place the code next to the generated entry and import it with a relative specifier such as `./adapter.js`. Commit the host’s package manifest and lockfile when dependencies change. [Reference implementation](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/implementations/serial-fetch/index.js)

## Implement the browser contract

The demo constructs a fresh instance for each fixture. Its module must default-export a class with these methods.

| Method | What the demo expects |
| --- | --- |
| `setup({endpoint})` | Configure the instance with the supplied same-origin upload API. The host awaits setup. |
| `add({name, file, progress, warn})` | Upload the supplied browser `File`. Return a promise that resolves to the completed object key and rejects on failure or cancellation. Report progress as a fraction from 0 to 1. |
| `cancel()` | Stop the upload and return a promise that settles after backend abort and cleanup. |

If your dependency has a different public API, translate calls in the adapter. The harness supplies the existing Node signing backend. It accepts batches of up to five requested part numbers, returns complete presigned URLs with checksum headers, and completes or aborts the multipart upload. A batch containing part 6 goes to task B. Other batches go to A. The library controls its batching, scheduling, dependencies and transport. The trace observes browser fetch and XHR. A candidate with a different signing protocol also needs a compatible adapter or backend. [Signing API](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/docs/http-api.md)

## Run the demo and the proof

From the parent checkout, launch the interactive server and choose the new module in the top navigation. The deterministic URL for this example is `/a/sublimate/?scenario=success&implementation=team-uploader`. Choose **Cancel during upload** to run the other case.

```sh
./proof/compatible/run.sh --candidate-worktree --interactive
```

For an automated run, stop the interactive server and pass a new destination directory. This starts MinIO, separate signing processes with distinct temporary credentials, and a real Chromium browser. The directory must not already exist.

```sh
out=$(mktemp -d)
./proof/compatible/run.sh --candidate-worktree "$out/evidence"
ls "$out/evidence/experiments/team-uploader"
```

| Case | What the full proof checks |
| --- | --- |
| Successful handoff | The selected implementation runs. Both tasks sign URLs used in actual storage PUTs, including task B for part 6. All six parts are accepted, completion succeeds, and the downloaded 36 MiB bitmap matches the fixture SHA-256. A fresh visitor opens the direct S3 read link without an app session, decodes the image, and verifies its dimensions and hash. |
| Mid-upload cancellation | The browser cancels after storage accepts part 1. The upload promise rejects, the backend acknowledges abort, and storage reports zero objects and zero unfinished multipart uploads at that run’s key. |

Each candidate gets a JSON receipt and WebM recording per case. The original four baseline cases keep their existing paths and assertions. PR CI also clicks through the demos in Chromium and Firefox. The commercial AWS proof uses the same case matrix. Its receipts and recordings appear in the workflow artifact under `experiments/<id>/`. The public smoke check verifies the deployed demo selections and HTTP outcomes. These generated cases exercise the documented behaviors. Production requirements such as recovery across a browser restart need their own cases.

For a commercial AWS example, compare the Serial Fetch success and cancellation receipts. Both identify the browser bundle by SHA-256 and pin each repository to its tested commit. [Successful handoff](./evidence/48094063499-1/serial-fetch/success.json) · [Cancellation after part 1](./evidence/48094063499-1/serial-fetch/cancel.json)

## Publish a candidate

1. Merge the implementation and its tests into the demo repository.
2. Update the parent submodule pin to that merged commit and open a parent PR. The parent’s CI records exactly which code it exercised. Local `--candidate-worktree` lets contributors test a new child commit before updating the parent pin.
3. To put the tested revision in an open Fargate session, use the **refresh-apps** operation. Opening a new public session or running the private AWS proof also picks up every registered candidate. The host serves all candidate bundles under the existing Sublimate route. Adding an implementation requires no additional Fargate service. [Deployment and verification](deployment.md#open-the-live-demos-on-the-internet)

An agent can start from this request:

> Add an uploader module and demo called Team uploader with ID team-uploader. Use the implementation in [package or file]. Follow docs/add-an-implementation.md, keep both baseline demos, run the full integration matrix, and report the candidate’s success and cancellation receipts.
