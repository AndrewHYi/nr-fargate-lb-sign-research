# Run Seep from the same AWS session as the S3 demos

Contributor: Andrew and Codex

Status: decided

## Alternatives

GitHub Pages can serve the Seep assignment between sessions. During a team walkthrough, sending someone there from the AWS demos made it hard to tell which site to use.

## Rationale

The Fargate image includes the same reviewed Seep submissions as the permanent gallery. A visitor can try any of the original uploaders and both styles of Seep implementation on one domain. Seep keeps its browser-local signing and storage simulator.

## Evidence

The [public browser check](../../proof/check-session-gallery.mjs) follows the link from each original uploader, compares each served candidate module to its reviewed bytes, completes the upload and checks cancellation.

## Agreement

Andrew chose the existing AWS session as the shared entry point for every demo.
