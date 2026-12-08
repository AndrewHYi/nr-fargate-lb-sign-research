# Show the bytes and the signer handoff in each live upload

Contributor: Andrew and Codex

Status: finding

## Alternatives

The original apps displayed aggregate progress, signer totals and a final result. A generated illustration could describe the file independently of the upload.

## Rationale

The inspector reads six samples from the same browser File used by the uploader. Each part reacts to the observed storage PUT. The trace distinguishes the signing service response from the S3 response and ties the API request to the task log using a server-generated UUID.

## Evidence

Both standalone browser suites exercise the upload trace. The parent comparison checks the part-six hex sample and the browser-observed HTTP 403 or HTTP 200 in both Chromium and Firefox against MinIO. The commercial AWS public check uses the same assertions against Amazon S3.
