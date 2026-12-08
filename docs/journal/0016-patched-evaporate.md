# Test task-presigned URLs in an EvaporateJS fork

Contributor: Andrew and Codex

Status: decided

## Alternatives

The existing alternatives use Sublimate, Serial Fetch or Ferrumist to upload from the browser. This candidate keeps the upstream EvaporateJS transfer engine so the team can evaluate a fork directly against stock 2.1.4.

## Rationale

A task returns a complete signed URL and checksum for each part. Evaporate uses its existing scheduler, file slicing, progress reporting and XHR for the PUT. The server owns start, completion and abort. The endpoint mode supports uploads and cancellation within one browser session.

## Evidence

The fork is based on upstream commit f9e103891f280e637dbc6e3d51dc5db7dcb8209b, whose evaporate.js matches the stock demo package byte for byte. [Fork patch](https://github.com/AndrewHYi/EvaporateJS/pull/1) · [Upstream and presigned tests](https://github.com/AndrewHYi/EvaporateJS/actions/runs/48157206496)

## Agreement

Andrew requested a genuine EvaporateJS fork patched with the signing fix and exercised as another demo.
