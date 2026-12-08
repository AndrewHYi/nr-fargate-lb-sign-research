# Contributing

Install Python 3.9+ and Node 24. Clone with `--recurse-submodules`. Run `python3 -m unittest discover -s tests` and `node scripts/check-pins.mjs`. Run each affected child's checks in its own checkout. Submit child changes first, then update gitlinks in a parent PR.

Open a pull request with the behavior change and the checks you ran. Use generated data for public examples.

Every uploader contribution must include its registered demo, passing functional and security checks, and evidence from the selected module. The [contributor walkthrough](./docs/add-an-implementation.md#required-module-qa) gives the local command and the Fargate acceptance steps.
