# Using both uploaders in an ordinary browser

Contributor: Andrew and the independent demo reviewer

Status: finding

## Alternatives

The automated recording reproduces a fixed sequence of uploads. The interactive launcher lets a visitor initiate a new upload, switch to the single-signer control, and inspect the network requests in their own browser.

## Rationale

A reviewer used the two live pages in installed Chrome with ordinary hostname resolution. Evaporate displayed task A's browser credentials and B's sixth-part signature. Five parts succeeded and MinIO rejected part six with HTTP 403 SignatureDoesNotMatch. Sublimate displayed B's sixth part in the accepted column, reached 100%, and resolved its upload promise.

## Evidence

Run the [interactive walkthrough](../../proof/compatible/README.md#2-run-the-interactive-demos). The [browser check](../../proof/compatible/check-interactive.mjs) repeats both clicks against real MinIO and inspects the sixth response.
