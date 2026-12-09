# Give each new uploader its own open-source project

Contributor: Andrew and Codex

Status: decided

## Alternatives

Serial Fetch began as an in-tree reference. Ferrumist established a separate package with its own source, tests and releases. Rehydrate initially extended the in-tree reference.

## Rationale

An independent project allows another application to install and test the uploader without the demo host. Each demo pins a reviewed dependency revision and verifies that package in the shared storage harness.

## Evidence

Rehydrate ships a typed ES module with independent unit, Chromium and Firefox recovery tests. The browser fixture exercises the same HTTP 307 signer handoff and referrer policy as the demo. CI installs the packed archive in a clean consumer and saves the tested release artifact. [Public repository](https://github.com/AndrewHYi/rehydrate) · [Package verification](https://github.com/AndrewHYi/rehydrate/actions/runs/48176231994)

## Agreement

Andrew requires each new demo dependency to be a separate open-source GitHub project with full tests and CI/CD.
