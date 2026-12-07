# A smaller S3 uploader

I'd like to spend this week reproducing the signing failure in EvaporateJS and trying the same upload with a small TypeScript replacement. We use Evaporate to upload files directly from the browser to S3. Its latest npm release is 2.1.4, from 2017, and the signing issue is still open. [Evaporate on npm](https://www.npmjs.com/package/evaporate) · [EvaporateJS issue #468](https://github.com/TTLabs/EvaporateJS/issues/468)

Two Fargate tasks can have the same S3 permissions and still have different temporary credentials. In the case reported upstream, the browser gets its access key ID and session token from task A. If the load balancer sends the signing request to task B, Evaporate pairs A's credentials with B's signature. S3 returns a 403.

I'd have the signing task return a complete presigned URL for each part. The task checks that the user can write to that S3 object, then uses the AWS SDK and its own credentials to generate the URL. The browser sends the bytes straight to S3. Task B can sign the next part even if task A signed the first one.

## What I'd show the team

I'd put the two uploaders on separate demo pages backed by the same S3 bucket and two Fargate tasks. Each run would use the same file, with explicit routing so we can tell which task signed each request.

| Demo | What I'd expect |
| --- | --- |
| Evaporate, with task A supplying the client settings and signing every request | The upload completes. This checks that the existing uploader works with the demo bucket. |
| Evaporate, with the same client settings and task B signing a request | S3 returns a 403 on that request. Record the S3 error code alongside the signing task. |
| New uploader, with A and B each signing a part of the same upload | The upload completes. Download the object and compare its checksum with the original file. |

## What we'd own

I'd make the browser uploader a standalone open-source TypeScript package with a permissive license. The Fargate app would be one example backend. Keeping the package small means writing down which Evaporate behaviors we actually use and testing each one. The cross-task upload above belongs in the integration tests.

The v1 feature list is still open. If someone closes the tab halfway through a large upload, do they need to pick up where they left off tomorrow? If so, the uploader needs access to the same file across sessions and a record of which parts made it to S3.
