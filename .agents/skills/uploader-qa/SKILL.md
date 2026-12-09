---
name: uploader-qa
description: Qualify a new or replacement browser uploader in the Fargate signing harness. Use when scaffolding a module, changing its implementation or dependency pin, adding its demo, or reviewing its acceptance evidence.
---

# Qualify an uploader

1. Require a separately maintained open-source GitHub package for each new uploader. Verify its license, installation and API docs, contribution and security guidance, independent unit and browser tests, and CI/CD artifact or release. Install at a full commit SHA, record the passing package CI run, and retain transfer logic in the package.
2. Work from the recursive research checkout. Register the actual implementation in `demos/sublimate/implementations/catalog.json` with its own ID and bare name. Open its `After · <name>` link and confirm that it loads the intended module. Use the same test image, signing backend and comparison baselines as the other demos.
3. Run the [required module QA](../../../docs/add-an-implementation.md#required-module-qa). Every implementation must pass the handoff, cancellation and denied-PUT tests and all shared security checks. Add a focused test for any extra behavior you claim.
4. Run the complete gate on your changes, then require the parent’s protected `verify` check on the PR pin. Check the production audit and the passing `<id> denied` browser case in the CI log. Inspect `experiments/<id>/success.json` and `cancel.json` and their recordings in the MinIO artifact. Match the module ID, bundle digest and revision in the receipts to the uploader being promoted.
5. After merge, publish the registered demo through an authorized public Fargate session and verify the public check exercised that ID. In the handoff include the runnable demo link, tested revision, CI artifact and public verification run. If the session is closed, report Fargate QA as pending until an authorized session passes. Keep credentials and signed object URLs out of PRs, logs and evidence.
