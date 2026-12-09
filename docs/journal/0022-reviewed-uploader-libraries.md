# Grade and publish the same browser module

Contributor: Andrew and Codex

Status: decided

## Alternatives

The original take-home compiled one TypeScript file with browser APIs. Pull requests can now also import reviewed, version-pinned libraries for HTTP, validation and request IDs.

## Rationale

The gallery rebuilds the candidate source with the upstream compiler. For library submissions it checks that the resulting module has the same SHA-256 as the one that passed the upstream browser tests. Reviewers can compare a handwritten uploader with a library-assisted one using the same upload and cancellation checks.

## Evidence

[Seep compiler and grading workflow](https://github.com/AndrewHYi/seep/pull/5) and [handwritten submission](https://github.com/AndrewHYi/seep/pull/4).

## Agreement

Andrew requested parallel handwritten and library-assisted submissions, with passing assignment and gallery checks followed by a deployed browser demonstration.
