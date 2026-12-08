# Seventy-two hours for visitors to compare the uploaders

Contributor: Andrew and Codex

Status: decided

## Alternatives

A one-hour viewing window gives visitors a short time to coordinate. Keeping the services up indefinitely incurs continuing compute and load-balancing charges.

## Rationale

Start the viewing clock after a public browser verifies both apps. Reserve one run, publish a UTC closing time, and arm an independent AWS timer. GitHub handles removal of the stack and retries interrupted cleanups. The native cutoff closes ingress and stops the services and load balancer if scheduled GitHub jobs are delayed.

## Evidence

The [commercial proof workflow](../../.github/workflows/proof.yml), [native shutdown](../../infra/proof.yaml), [deadline check](../../infra/arm-expiry.sh), and [session index](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md) identify the scope and lifecycle.

## Agreement

Andrew approved a public 72-hour Fargate session with a $20 budget.
