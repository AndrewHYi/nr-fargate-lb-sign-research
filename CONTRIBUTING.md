# Contributing

Install Python 3.9+ and Node 24. Clone with `--recurse-submodules`. Run `python3 -m unittest discover -s tests` and `node scripts/check-pins.mjs`. Run each affected child's checks in its own checkout. Submit child changes first, then update gitlinks in a parent PR.

Open a pull request with the behavior change and the checks you ran. Use generated data for public examples.

To try another uploader, follow [Add an uploader implementation and demo](./docs/add-an-implementation.md).
