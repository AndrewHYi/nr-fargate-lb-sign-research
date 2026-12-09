# Resume the signer handoff in a new browser tab

Contributor: Andrew and Codex

Status: decided

## Alternatives

The single-tab demos keep the completion manifest in browser memory. A browser-local manifest could survive closing the tab, but each browser would then be responsible for writing and expiring its own copy.

## Rationale

Rehydrate saves each returned ETag in the existing S3 session record before marking the part saved. The same browser can recover the original multipart upload after closing the tab. Regenerating the deterministic fixture lets task B sign the remaining 6 MiB without asking for another file.

## Evidence

The Chromium and Firefox walkthrough closes the first tab after five receipts, checks the same upload ID on every PUT, and verifies the SHA-256 of the completed test card. [Browser check](../../proof/check-uploads.mjs) · [Local walkthrough](../../proof/compatible/README.md)

## Agreement

Andrew approved implementing Rehydrate as another After demo.
