# Add an uploader implementation and demo

Every registered uploader gets its own browser demo, fixture inspector, developer trace, and the same required QA suite. **Before · EvaporateJS** shows S3 rejecting part 6 when the signer changes. Every **After** demo exercises the same signing fix. The browser uses the complete S3 URL issued by the signing task, keeping that task’s credentials and signature together.

**After · Serial Fetch** shows what changes when you supply your own uploader. It uses the same signing API, Fargate tasks, and fixture as **After · Sublimate**. Sublimate batches URL requests, uploads up to five parts concurrently with XHR, and retries transient failures. Serial Fetch requests and uploads one part at a time with native `fetch()`, making one attempt per part. The harness tests the same successful handoff and cancellation for both.

**After · Ferrumist** is a worked example of registering a packaged class. Its entry re-exports a separate npm dependency installed from GitHub at a full commit SHA. The demo manifest and lockfile record the dependency, so a clean checkout builds it with `npm ci`. The package embeds Rust-compiled Wasm in a single lazy-loaded browser module, so the existing receipt digest covers the JavaScript adapter and Wasm together. Rust requests signed URLs from the same backend in batches of two and uploads parts sequentially. [Ferrumist package and rebuild guide](https://github.com/AndrewHYi/ferrumist)

**After · EvaporateJS Patched** shows how to test an upstream fork. The host installs the fork at a full Git SHA and adapts its native `create/add/cancel` interface to the demo. The same browser QA checks the fork’s XHR uploads, one signing request per part, and the shared handoff, cancellation and denial cases. [Fork](https://github.com/AndrewHYi/EvaporateJS/tree/fargate-presigned) · [Demo adapter](https://github.com/AndrewHYi/sublimate-fargate-demo/tree/main/implementations/evaporate-patched)

## Start with an independent package

Publish the uploader in its own public GitHub repository with an open-source license, documented API and install instructions, contributor and security reporting guides, and a reproducible release process. The package must have its own CI for unit tests, browser behavior and a clean install of the distributed package. Deliver a tested package artifact through CI/CD. Serial Fetch is the historical in-tree reference. New demos follow the independent package model. [Rehydrate package and CI](https://github.com/AndrewHYi/rehydrate)

Use Node 24 and a recursive research checkout. Install the package at a reviewed full Git commit, then register its exported class in the demo host. Replace the example repository, SHA and package name with the actual values.

```sh
cd demos/sublimate
git switch -c feat/team-uploader
npm install --save-exact 'git+https://github.com/your-team/uploader.git#<full-commit-sha>'
node scripts/add-implementation.mjs team-uploader "Team uploader" @your-team/uploader
```

The last command generates a default re-export. For a named export, append its name. A local adapter can translate a different API. Keep transfer and recovery behavior in the external package. Commit the host manifest, lockfile, catalog and adapter together. The build checks that the declared package contributes code to the selected browser bundle and that its installed revision matches the lockfile. Include the external repository, exact commit, passing package CI run and host verification in the handoff.

## Implement the browser contract

The demo constructs a fresh instance for each fixture. Its module must default-export a class with these methods.

| Method | What the demo expects |
| --- | --- |
| `setup({endpoint})` | Configure the instance with the supplied same-origin upload API. The host awaits setup. |
| `add({name, file, progress, warn})` | Upload the supplied browser `File`. Return a promise that resolves to the completed object key and rejects on failure or cancellation. Report progress as a fraction from 0 to 1. |
| `cancel()` | Stop the upload and return a promise that settles after backend abort and cleanup. |

If your dependency has a different public API, translate calls in the adapter. The harness supplies the existing Node signing backend. It accepts batches of up to five requested part numbers, returns complete presigned URLs with checksum headers, and completes or aborts the multipart upload. A batch containing part 6 goes to task B. Other batches go to A. The library controls its batching, scheduling, dependencies and transport. The trace observes browser fetch and XHR. A candidate with a different signing protocol also needs a compatible adapter or backend. [Signing API](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/docs/http-api.md)

## Required module QA

Every uploader, including an adapter around an external package, must appear as a working `After · <name>` demo and pass at least these three functional cases. The harness selects each implementation from the catalog and executes its built browser bundle.

| Required case | Passing result |
| --- | --- |
| Signer handoff | Tasks A and B sign parts of the same test image. Storage accepts B’s sixth part, completion resolves to the expected key, and a fresh browser can open the direct image link. Its 36 MiB bitmap matches the source dimensions and SHA-256. |
| Mid-upload cancellation | After the first accepted PUT, cancelling rejects the upload, the backend aborts it, and storage contains neither a completed object nor an open multipart upload at that key. The demo offers no image link. |
| Denied storage PUT | The Chromium fixture denies an actual PUT. The uploader awaits backend abort, rejects the upload, and exposes no completion or image link. |

The security checks apply to the reference uploader and every registered module, including Rust/Wasm behind a JavaScript adapter.

- The browser must use the task-issued PUT URL and send the signed checksum for the actual bytes. The recording harness fails if it intercepts an HTTP request to a destination outside the app and designated storage endpoints.
- App output must keep signing credentials and presigned URLs out of the developer trace and application console. Only a completed upload gets a shareable GET for its own object, valid for at most 15 minutes. The published receipt contains the module identity and verified outcomes.
- The demo host’s production npm dependency audit must pass with zero high or critical advisories. This audits npm’s advisory data for the host dependency tree. For code built in another ecosystem, also review that package’s own checks at the pinned revision.

Run the full gate from the parent checkout using Node 24. This command installs the locked dependencies and both browsers, runs the audit, unit and browser tests, follows the demo links in Chromium and Firefox, and records the storage cases against MinIO. A successful run prints the new evidence directory. Linux hosts that need browser system libraries can run `(cd proof && npx --no-install playwright install-deps chromium firefox)` after the initial dependency install.

```sh
out=$(mktemp -d)
./proof/compatible/run.sh --candidate-worktree --qa "$out/evidence"
ls "$out/evidence/experiments/team-uploader"
```

The protected parent `verify` job runs the same gate on the pinned revision. The job log records the production audit and the Chromium case named `<id> denied`. Link the successful CI run and the candidate’s `success.json`, `cancel.json` and matching WebMs in its artifact. Each receipt identifies the selected module and bundle SHA-256. After merge, supply the runnable Fargate demo URL and a successful **Commercial AWS proof → public_check** run for that ID and revision. A registered demo with only local results has **Fargate QA pending**.

## Run the demo and inspect receipts

From the parent checkout, launch the interactive server and choose the new module in the top navigation. The deterministic URL for this example is `/a/sublimate/?scenario=success&implementation=team-uploader`. Choose **Cancel after one part uploads** and click **Start cancellation demo**. It cancels automatically.

```sh
./proof/compatible/run.sh --candidate-worktree --interactive
```

Each candidate gets a JSON receipt and WebM recording for successful handoff and cancellation. The original four baseline cases keep their existing paths and assertions. PR CI also clicks through the demos in Chromium and Firefox. The commercial AWS proof uses the same case matrix. Its receipts and recordings appear in the workflow artifact under `experiments/<id>/`. The public smoke check verifies the deployed demo selections and HTTP outcomes. These generated cases exercise the documented behaviors. Production requirements such as recovery across a browser restart need their own cases.

For a commercial AWS example, compare the Serial Fetch success and cancellation receipts. Both identify the browser bundle by SHA-256 and pin each repository to its tested commit. [Successful handoff](./evidence/48094063499-1/serial-fetch/success.json) · [Cancellation after part 1](./evidence/48094063499-1/serial-fetch/cancel.json)

## Publish a candidate

1. Merge the implementation and its tests into the demo repository.
2. Update the parent submodule pin to that merged commit and open a parent PR. The parent’s CI records exactly which code it exercised. Local `--candidate-worktree` lets contributors test a new child commit before updating the parent pin.
3. To put the tested revision in an open Fargate session, use the **refresh-apps** operation. Opening a new public session or running the private AWS proof also picks up every registered candidate. The host serves all candidate bundles under the existing Sublimate route. Adding an implementation requires no additional Fargate service. [Deployment and verification](deployment.md#open-the-live-demos-on-the-internet)

An agent can start from this request:

> Add an uploader module and demo called Team uploader with ID team-uploader. Use the package from [public GitHub repository and full commit SHA]. Follow docs/add-an-implementation.md, keep both baseline demos, run the full integration matrix, and use the uploader-qa skill. Report the demo URL, CI evidence and public Fargate verification.
