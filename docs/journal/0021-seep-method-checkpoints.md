# Let candidates grade one uploader method at a time

Contributor: Andrew and Codex

Status: decided

## Alternatives

The first starter gave candidates setup, add and cancel. Its end-to-end tests required several pieces of the upload to work before a candidate could see a passing result.

## Rationale

Each multipart operation now has its own typed inputs, TODO and focused browser test. A candidate can run a single method's test while other methods are unfinished. The full grade still checks that the methods work together through the public uploader.

## Evidence

[Assignment and method guide](https://github.com/AndrewHYi/seep#readme) and [checkpoint tests](https://github.com/AndrewHYi/seep/blob/main/test/steps.test.mjs).

## Agreement

Andrew asked for small public methods, hints and an iterative test for each important part of the upload.
