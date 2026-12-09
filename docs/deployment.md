# Running the Fargate signing proof

The manual **Commercial AWS proof** workflow builds all three container images from a recursive checkout, provisions a disposable CloudFormation stack, runs Chromium in that VPC, downloads verified evidence and deletes the stack. A successful job produces a recording and JSON summary for each of the four baseline cases and both cases for every registered uploader. GovCloud verification requires its own run and region-specific setup.

<a id="open-the-two-live-demos-on-the-internet"></a>

## Open the live demos on the internet

[Check the live session index for the AWS demo links and closing time](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md). The index shows when the demos are offline.

A maintainer can start a one-hour or 72-hour public session in a connected commercial sandbox. Each visitor uploads the same 36 MiB test image directly to Amazon S3. The HTTPS address belongs to API Gateway. Its VPC link forwards signing requests through the internal ALB to Fargate tasks A and B. A personal domain, VPN and local server are unnecessary.

1. Connect the sandbox role as described below. Choose a paid session only if its variable costs are acceptable. AWS Budgets sends delayed alerts. On-demand Fargate, load balancing, IPv4, requests, and storage continue accruing charges until their resources stop or are deleted. [AWS Budgets update frequency](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)
2. Dispatch the **Commercial AWS proof** workflow on `main` with operation **public-demo**. Select **72** viewing hours for a three-day session. The default is **1** hour. The three-day CLI command is `gh workflow run proof.yml --ref main -f operation=public-demo -f viewing_hours=72`. [Open the workflow](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/workflows/proof.yml)
3. Open the new run. The Fargate browser first verifies the four baseline cases and a successful upload and cancellation for each registered candidate. A second browser on a GitHub-hosted runner exercises the demos from outside the VPC. After both checks pass, the **publish** job arms the AWS timer and posts the UTC deadline and links to **Before · EvaporateJS** and every **After** demo, including Sublimate and each registered uploader, in the run summary. The live session index publishes the same links, deadline and AWS menu. Share the index to give visitors a stable GitHub address across sessions.
4. Click **Upload test image** in each app. Evaporate should show five accepted parts and S3's sixth-part rejection. Every After demo should show part 6 in task B's accepted column and a resolved upload. Click **Open uploaded image in S3** on a successful run. The URL opens the completed bitmap directly in a new tab and can be shared for up to 15 minutes. The private bucket retains its existing one-day lifecycle. The proof receipt records the HTTP response, image dimensions and SHA-256.
5. At the published deadline, an AWS EventBridge rule invokes a Lambda function that closes the public API stage, scales both Fargate services to zero and removes the load balancer. The rule has one-minute resolution. The hourly **Commercial AWS proof** workflow checks the live index at minute 17, deletes the expired stack and its bucket contents, and then marks the index closed. GitHub can delay scheduled runs. Check the cleanup run for confirmation. [GitHub scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

The live index reserves one public session before provisioning. A second launch stops before creating AWS resources. Startup has a two-hour timeout for recovery after a cancellation. A failed proof, public check or publication starts cleanup immediately. If deletion fails, the reservation stays in place and hourly runs retry. To close early or retry manually, use the original run ID and attempt in the [cleanup command](#clean-up-an-interrupted-run).

The public mode adds an HTTP API, a VPC link, and an ingress rule scoped to that link. API Gateway forwards the viewer host and the original path, preserving the apps' same-origin cookie and POST checks. The bucket accepts the generated public HTTPS origin for CORS. The API's default throttle is 10 requests/second with a burst of 25. Fixture bytes travel directly to S3. The fixed-duration session and throttling reduce expected costs. AWS billing can still exceed a budget. [Private ALB integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)

Merging a Seep submission refreshes the open AWS session when more than 15 minutes remain. If the window is closed or winding down, the next session includes the submission. The public browser check runs each accepted uploader, checks the image and cancels another upload.

To publish other updated demo apps during an open session, merge the new demo pins into the parent’s default branch. Dispatch `gh workflow run proof.yml --ref main -f operation=refresh-apps -f cleanup_run=ORIGINAL_RUN_ID-ATTEMPT`. The workflow updates the two app images on the existing Fargate services, preserves the public address and cutoff, then checks the baseline handoff and each candidate’s upload and cancellation. The target run ID appears in the session index’s verification link.

## Trace a demo request

Open any live demo and select a part in the byte inspector. Each tile maps the first 256 bytes of that part to grayscale. The hex row shows the first 16 bytes and their offset in the same file sent to S3.

Click **Upload test image** and follow **Request log**. Filter the browser console for `[upload trace]` or inspect `window.proof.trace`. Expand **Request ID** on a signing or lifecycle API response to copy the ID. It matches one structured event in the Fargate task log. The browser captures the HTTP result for direct S3 requests.

With access to the proof stack, open its **Logs** resource in CloudFormation and select the log group in CloudWatch Logs Insights. Copy the request ID from the browser into this query.

```text
fields @timestamp, demo, scenario, task, action, status, elapsedMs
| filter event = "upload-api" and requestId = "PASTE-REQUEST-ID"
| sort @timestamp asc
```

The log group retains these events for one day. Each entry contains the operation, task, HTTP result, elapsed time and request ID. The public browser trace can be used without AWS access.

## Prepare a commercial AWS sandbox

Use a dedicated sandbox account and a region with two available AZs, Fargate and application load balancers. The stack uses a VPC, two public subnets for outbound connectivity, an **internal** ALB, ECR, private S3 storage, CloudWatch Logs and three Fargate tasks. Budget for these resources and public IPv4 addresses until cleanup finishes.

The research repository uses `us-east-2`. From a trusted checkout of the parent repository, an account administrator with AWS CLI, jq and GitHub repository administration access can approve the template and connect the sandbox.

```sh
AWS_PROFILE=sublimate-sandbox AWS_REGION=us-east-2 infra/approve-proof-template.sh
```

The command checks the repository’s immutable GitHub OIDC subject, installs the scoped IAM policies, uploads a private copy of `infra/proof.yaml` under its SHA-256 digest, and connects the GitHub Actions role. Run it again after reviewing a change to the deployment template. GitHub can deploy the approved bytes using the CloudFormation execution role. The permissions boundary limits the generated ECS and shutdown roles. [Bootstrap template](../infra/sandbox-controls.yaml) · [GitHub OIDC trust](../infra/sandbox-role.yaml)

The command sets all five Actions repository variables. You can check the variable names in **Settings → Secrets and variables → Actions → Variables**.

| Variable | Value |
| --- | --- |
| `AWS_PROOF_REGION` | Commercial AWS region |
| `AWS_PROOF_ROLE_ARN` | GitHub Actions OIDC role |
| `AWS_PROOF_CFN_ROLE_ARN` | CloudFormation execution role |
| `AWS_PROOF_TASK_BOUNDARY_ARN` | Permissions boundary for the generated roles |
| `AWS_PROOF_TEMPLATE_URL` | Private S3 URL of the approved CloudFormation template |

The deployment creates a VPC, internal ALB, ECR repository, ECS services, log groups and private S3 bucket. Public sessions also use API Gateway, an EventBridge rule and a shutdown Lambda. [Stack resources](../infra/proof.yaml) · [Proof commands](../infra/run-proof.sh) · [Cleanup commands](../infra/cleanup.sh)

Every object in the unversioned proof bucket becomes eligible for expiration after one day. The same bucket-wide rule aborts incomplete multipart uploads after one day. S3 rounds day-based deadlines to midnight UTC and processes lifecycle work asynchronously. Session cleanup explicitly removes uploads, objects and the bucket. The separate bootstrap bucket holds approved templates while the sandbox connection is in use. [S3 lifecycle timing](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intro-lifecycle-rules.html) · [Permanent project retirement](retirement.md)

## Run the proof

From the parent checkout, use a GitHub account that can dispatch the workflow on the default branch.

```sh
gh workflow run proof.yml --ref main -f operation=proof
gh run list --workflow proof.yml --limit 3
gh run watch <github-run-id> --exit-status
```

The stack is named `sublimate-proof-<github-run-id>-<attempt>`. Each job uses short-lived credentials. The workflow first creates the stack and its ECR repository, builds immutable image tags from the pinned checkouts, then updates the same stack to start the two services. A separate one-off Fargate task runs the browser. Public IPs provide outbound access to AWS APIs and ECR. The app security group accepts connections only from the internal ALB. Private proof mode accepts ALB requests from the proof task and treats that internal HTTP origin as secure for Web Crypto. Public mode also admits the API Gateway VPC link, and both browsers use HTTPS. S3 traffic uses HTTPS.

Each service has one task and two containers. The four ALB routes forward `/a/evaporate/*`, `/b/evaporate/*`, `/a/sublimate/*` and `/b/sublimate/*` to the named service and container. A and B share one application IAM role and receive separate temporary credentials from ECS. That role can operate on fixture and application state keys under this run. The separate browser role reads completed fixtures, checks cancellation, and writes artifacts to this run's evidence prefix. ECS execution permissions cover image pulls and log delivery. S3 bucket-level multipart listing applies to the disposable bucket, which belongs to a single run. [Fargate networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html) · [ECS multiple target groups](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/register-multiple-targetgroups.html) · [S3 IAM actions](https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazons3.html)

## Read and retain the evidence

| Scenario | Required observation |
| --- | --- |
| Evaporate control | Configuration from A, six S3 parts signed by A, resolved upload promise, downloaded bytes matching the fixture SHA-256 |
| Evaporate cross-task | Configuration from A, parts 1–5 accepted with A's signatures, a successful signature response from B for part 6, then HTTP 403 and `SignatureDoesNotMatch` on the actual S3 PUT. The upload promise rejects. |
| Sublimate success | S3 accepts all six parts, including presigned URLs from both A and B. The backend completes the upload and the downloaded bytes match the fixture SHA-256 |
| Sublimate cancel | After S3 accepts part 1, the runner holds later PUTs and clicks Cancel. The add promise rejects, the backend aborts and S3 lists zero objects and zero open multipart uploads at the run's exact key |

The generated file, `vapor-test-card.bmp`, is a 4096 × 3071 top-down, 24-bit bitmap. Its six numbered color bands line up with six 6 MiB upload parts. The SHA-256 is `0efe12a4597c32a36b44e2492a93da121a4bf23c70ea9d8269341334d785636b`. The approved IAM policy scopes each upload to a key ending in `fixture.bin`. A successful session issues a presigned S3 GET for that exact key with the bitmap MIME type and inline filename. Anyone holding the URL can view the image until the link expires. The proof checks the anonymous GET in a fresh browser and retains only the response metadata and hash. Historical recordings of the earlier byte-pattern fixture retain its original hash. [How S3 presigned links work](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)

The runner associates each completed S3 PUT with its successful signing response, using the actual signature and, for Sublimate, the full presigned URL in memory. It reads the failure code from S3's XML and checks for an S3 request ID. Only allowlisted public fields enter the summary. The recording shows the demo viewport and its synthetic file and key. The runner exports the baseline and registered implementation cases together after their assertions pass. Candidate results include the implementation ID. [Candidate contract and receipts](add-an-implementation.md)

Download the successful run's artifact before its 30-day expiry. From the parent checkout, import the verified files and regenerate the two recording indexes:

```sh
run=123456789-1    # replace with GITHUB_RUN_ID-GITHUB_RUN_ATTEMPT
artifact_dir=$(mktemp -d)
gh run download "${run%-*}" --name "commercial-aws-proof-$run" --dir "$artifact_dir"
node proof/import.mjs "$run" "$artifact_dir"
git -C demos/evaporate status --short
git -C demos/sublimate status --short
```

The importer maintains the four historical comparison cases. Additional implementations keep their own receipts and videos in the workflow artifact under `experiments/<id>/`. Review the eight baseline files, then commit and push each demo's `recordings/` changes to its own repository and update the two submodule pointers in the parent. Publishing the two matching submodule pins on the parent's default branch switches the comparison page to the imported Fargate videos, S3 receipts and workflow run. The importer checks all summaries and recording headers before copying, rejects conflicts with existing recordings, and adds direct links to each demo index. The GitHub deployment token has read access to source and publishes the workflow artifact.

## Clean up an interrupted run

The workflow uses a separate cleanup job with a fresh OIDC session, including after test failures. If a run was cancelled, timed out, or cleanup failed, dispatch the cleanup operation with the **original run and attempt**:

```sh
gh workflow run proof.yml --ref main -f operation=cleanup -f cleanup_run=123456789-1
```

Alternatively, use AWS CLI v2 and jq with an authorized session for the same sandbox account and region:

```sh
AWS_REGION=us-east-2 infra/cleanup.sh 123456789-1
```

The script verifies the stack tags and run parameter, stops the runner and services, aborts open uploads under both run-specific prefixes and deletes their keys. Before initiating deletion it checks the whole bucket for zero objects and zero open uploads. The ECR repository deletes its images with the stack. The cleanup job records the bucket check and confirms `DELETE_COMPLETE` against the saved stack ID and physical bucket in its GitHub step summary. If it joins a deletion already in progress, it verifies the archived resource statuses. A retry after deletion reports that the stack name is absent. If cleanup reports a CloudFormation operation in progress, wait for that operation and retry.

An operator can verify a completed deletion independently within CloudFormation's 90-day history. Use the original account and region. The check requires the run's historical stack ID, every listed resource in `DELETE_COMPLETE`, and zero owned buckets with that run's bucket prefix. For a public session also check the live index has released that run and follow the guard disarm step below. [CloudFormation resource history](https://docs.aws.amazon.com/cli/latest/reference/cloudformation/list-stack-resources.html)

```sh
AWS_PROFILE=sublimate-sandbox AWS_REGION=us-east-2 infra/verify-cleanup.sh 123456789-1
```

## Shut down a public session on a budget alert

An account operator can bind the public session’s existing shutdown function to a dedicated SNS topic. AWS Budgets publishes there when the sandbox’s existing USD 20 monthly cost budget reports more than USD 15 in actual spend. The operator uses separate account credentials. The demo and its GitHub deployment role have no guard administration permissions.

```sh
export AWS_PROFILE=sandbox AWS_REGION=us-east-2
export BUDGET_NAME=your-existing-monthly-budget
infra/budget-guard.sh prepare
infra/budget-guard.sh arm ORIGINAL_RUN_ID-ATTEMPT
```

Run `prepare` before `arm` so the topic exists and the budget has its own notification before any service can invoke the shutdown function. The command preserves the existing email alerts. Run `arm` once the public proof stack has created its expiry Lambda. It checks reported spend and alert state before and after binding. If either check fails, close the session using the cleanup operation above. The verification reads back the SNS endpoint and function policy without invoking the function.

AWS can take a day or more to report charges. Actual alerts fire once per budget period. Charges can exceed USD 20 before the notification arrives. The alarm covers whatever the selected monthly budget measures, including other sandbox workloads for an account-wide budget. The independent time-based cutoff and hourly stack cleanup still apply. The guard adds standard SNS requests and a Lambda invocation when a notification is delivered. [AWS Budgets timing and alert behavior](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-best-practices.html)

After the proof stack retires, release its binding and preserve the budget notification for the next session:

```sh
infra/budget-guard.sh disarm ORIGINAL_RUN_ID-ATTEMPT
```

Deleting the proof function removes its invocation policy. The separate `SublimateProofBudgetGuard` stack keeps the old SNS subscription until disarmed. Disarm refuses to remove the binding while the proof stack exists. Verify the guard stack's `ProofRun` parameter is empty and the dedicated topic has zero subscriptions. Its USD 15 AWS Budgets subscriber stays connected for the next session. If cleanup left a binding behind, the next `arm` can release it after confirming the previous run's `DELETE_COMPLETE` record and validating the new session and budget. [Permanent project retirement](retirement.md)
