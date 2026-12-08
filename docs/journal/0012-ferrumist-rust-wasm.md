# Run the multipart upload in Rust compiled to WebAssembly

Contributor: Andrew and Codex

Status: finding

## Alternatives

A Wasm helper could calculate a checksum while JavaScript still owns the upload. A separate Rust package can instead drive the multipart requests through the browser’s existing networking and File APIs.

## Rationale

Ferrumist uses the same Fargate signing contract as Sublimate and Serial Fetch, allowing a change in implementation language without changing the storage experiment. Embedding Wasm in the candidate module also makes the existing receipt digest cover the adapter and its executable bytes.

## Evidence

In Chromium the Rust export requested part URLs in pairs, so B signed parts 5 and 6. The browser suite verified all six PUT bodies and cancellation after part 1. When the first completion response was dropped after the backend committed, Rust replayed the identical manifest and obtained the original key with only one storage completion.
