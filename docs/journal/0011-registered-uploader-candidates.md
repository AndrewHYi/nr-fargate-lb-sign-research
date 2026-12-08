# Compare replaceable browser uploaders on the same signing tasks

Contributor: Andrew and Codex

Status: finding

## Alternatives

Each candidate could have its own demo repository, deployment and proof script. A registered browser module can instead share the existing fixture, signing API, task routing and proof runner.

## Rationale

The registry supplies both navigation and integration cases. Keeping the two original controls and their assertions makes a new implementation comparable even if its batching strategy or transport differs. Each receipt identifies the bundle that ran and checks its result against independent storage observations.

## Evidence

An independent contributor registered a fourth module that signed parts in pairs. The eight-case local run accepted its handoff from task A to task B, verified the downloaded bytes and verified cancellation. Omitting part 6 and returning an incorrect key after six accepted PUTs each caused the proof to fail.
