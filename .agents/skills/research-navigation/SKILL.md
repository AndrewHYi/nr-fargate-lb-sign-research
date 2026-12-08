---
name: research-navigation
description: Locate signing behavior, tests and evidence across the Sublimate research parent and its pinned child repositories.
---

Start with `git submodule status --recursive`. The parent owns the experiment and `infra/`. `demos/evaporate` owns the stock control and mixed-task comparison. `demos/sublimate` owns the example backend and fixed demo. `packages/sublimate` owns the browser API and its tests. Make changes in the repository that owns the behavior and update both library pins together when promoting a library change.

For each finding, identify the revision, environment, task, operation and reproducible observation. Use the outputs from the proof runner for commercial AWS claims. Keep local fixture results labeled as local. Queue findings worth retaining with the design-journal skill.

New browser upload implementations live in the Sublimate demo’s `implementations/` directory. Use [uploader QA](../uploader-qa/SKILL.md) and [the contributor walkthrough](../../../docs/add-an-implementation.md). The parent’s `proof/matrix.mjs` expands the pinned catalog into cases and artifact paths for local and commercial AWS runs.
