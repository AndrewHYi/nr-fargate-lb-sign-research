# Require a tested demo for every upload module

Contributor: Andrew and Codex

Status: decided

## Alternatives

Module owners could choose individual tests and share a recording. A common suite exercises the built module through its own catalog entry and produces comparable storage evidence.

## Rationale

Successful handoff, cancellation and a denied PUT cover different promise and storage outcomes. Checking the selected bundle, signed requests, logs and dependency advisories makes the same minimum apply to native JavaScript and packaged uploaders. A public demo lets a contributor repeat the result.

## Evidence

[Contributor gate and acceptance evidence](../add-an-implementation.md#required-module-qa) · [Browser denial and security checks](https://github.com/AndrewHYi/sublimate-fargate-demo/pull/17)

## Agreement

Andrew requested mandatory shared tests and security checks and a passing, registered demo for each new module.
