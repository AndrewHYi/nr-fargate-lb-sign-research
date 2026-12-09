# Let the first accepted part trigger the cancellation demo

Contributor: Andrew and Codex

Status: finding

## Alternatives

The original scenario relied on a second click. Slowing down each request could give the viewer more time to click Cancel.

## Rationale

A fast connection let the whole image upload before a viewer could click again. The browser now asks the uploader to cancel when storage accepts any part. This also works when two parts arrive out of order. The normal upload still supports manual cancellation.

## Evidence

On local MinIO the patched Evaporate demo reached 100% with a single click before the change. With the automatic trigger it stopped at 17% in Chromium and Firefox. The browser walkthrough exercises the scenario at normal network speed. [Walkthrough](../../proof/check-uploads.mjs)
