# Working on the signing research

Use the research-navigation skill to find the owning repository, tests, and evidence. Use the design-journal skill for new ideas, findings or agreed design changes. The canonical copies live under `.agents/skills/`. Start the agent in the parent checkout when working across repositories.

Every new uploader dependency must live in its own public open-source GitHub project with independent tests, CI/CD and a released or installable package. Pin the demo to a full commit SHA. Every new or replacement uploader must pass the [uploader QA skill](.agents/skills/uploader-qa/SKILL.md) and ship a working **After** demo. Use the [generator and acceptance guide](docs/add-an-implementation.md). Preserve the EvaporateJS and Sublimate baselines.
