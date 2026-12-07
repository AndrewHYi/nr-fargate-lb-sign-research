---
name: design-journal
description: Queue a public design idea, experimental finding or agreed decision from the multipart signing research for the end-of-turn journal.
---

When a discussion changes how we understand the design, summarize it in your own words. Include the contributor, alternatives considered, rationale and supporting evidence. An idea may remain open. Set `status` to `decided` only when you can record who agreed. A replacement decision links to its predecessor through `supersedes`; flush the earlier entry first.

From the parent checkout, pipe one JSON object to `python3 scripts/journal.py queue`. Supply `id` (stable lowercase slug), `title`, `status` (`idea`, `finding`, or `decided`), `contributor`, `alternatives`, `rationale`, and `evidence`. Agreed decisions also need `agreement`. Use a reproducible result, public issue, or revision as evidence. Omit any private customer details, session transcripts, credentials or signed URLs. An ordinary turn needs no entry.

The parent project's Codex and Claude Stop hooks run the same writer. To retry after an interrupted turn, run `python3 scripts/journal.py flush`. The rendered entry appears under `docs/journal/` for review in the working tree.
