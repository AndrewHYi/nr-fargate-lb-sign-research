# Show a completed upload through a direct S3 image link

Contributor: Andrew and Codex

Status: decided

## Alternatives

The original six-part byte pattern supported hash verification. A deterministic bitmap lets people recognize the same file before and after upload.

## Rationale

The 36 MiB test card preserves all six part boundaries and the reproducible signer handoff. After completion the demo issues a short-lived GET for the session’s object. Permanent receipts record the image dimensions and SHA-256 while S3 lifecycle rules clean up the object.

## Evidence

Both demo fixtures generate the same 4096 × 3071 BMP. The shared browser proof verifies the source preview and compares the anonymously downloaded image against that hash. [Verification contract](../deployment.md)

## Agreement

Andrew requested a test image and a publicly viewable S3 URL demonstrating the actual upload.
