# Install Ferrumist as a standalone Git dependency

Contributor: Andrew and Codex

Status: decided

## Alternatives

The initial Rust/Wasm experiment shipped from a folder in the demo repository. A separate package allows another project to install and verify the uploader independently.

## Rationale

The library owns its Rust build, generated browser module, lockfiles, tests and package metadata. The demo pins a Git revision through npm. The Fargate harness checks the installed implementation against the same signing API and test image.

## Evidence

A fresh npm consumer installed the package and initialized the included Wasm without SSH credentials or a Rust build. [Standalone package](https://github.com/AndrewHYi/ferrumist) · [Canonical CI run](https://github.com/AndrewHYi/ferrumist/actions/runs/48133609952)

## Agreement

Andrew requested a standalone repository and package-manager installation without a registry release.
