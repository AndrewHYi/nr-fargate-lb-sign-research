# A public address for a temporary Fargate comparison

Contributor: Andrew and Codex

Status: idea

## Alternatives

The local launcher requires the visitor to run the project. The original Fargate workflow opens its browser inside the VPC and removes the stack when recording finishes. A public session lets visitors start their own uploads against the same Fargate services and S3 bucket.

## Rationale

An AWS-managed HTTPS endpoint can forward the two apps through the internal load balancer and preserve the repeatable signing handoff. An outside browser can test the public address before the workflow shares it. The proposed viewing window lasts one hour. AWS billing notifications are delayed, so this approach still requires an account and spending terms suitable for a metered public service.

## Evidence

The [public-session instructions](../deployment.md#open-the-two-live-demos-on-the-internet) describe the gateway, verification and teardown. [API Gateway private integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html) support HTTP proxy integrations to an internal ALB listener.
