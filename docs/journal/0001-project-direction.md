# Why we are trying Sublimate

Contributor: Andrew. Status: decided. Evidence: the approved research plan and the [upstream report](https://github.com/TTLabs/EvaporateJS/issues/468).

We want to know whether the same multipart upload works when a load balancer sends successive signing requests to different Fargate tasks. Both tasks assume the same IAM role. Each can receive a different temporary access key and session token. An upload configured by one task can therefore present a credential that does not match the task that calculated its signature. We have an upstream report and a way to test it. The AWS result belongs in the recordings when the experiment runs.

We considered keeping requests on the original task, changing the way Evaporate signs requests, and owning a small browser dependency. Task affinity makes the upload depend on that task surviving. A change to Evaporate would carry its broader API and upload lifecycle into this experiment. Andrew chose an independent MIT-licensed TypeScript package so we can specify the behaviors we need, test them in isolation, and let the server own each complete signed URL. We keep stock Evaporate as the control.

The first comparison uses explicit task routing, a shared role, and the same generated file. A successful replacement upload needs a downloaded checksum. A useful failure recording needs the error that S3 returned and the identity of the signing task.

## Open with the consuming team

We still need to check whether an AWS SDK on the server satisfies the ticket, whether consumers inspect the completion XHR body, and whether resuming after closing a tab is a product requirement. A commercial AWS result will also need a separate GovCloud check before anyone relies on it there.
