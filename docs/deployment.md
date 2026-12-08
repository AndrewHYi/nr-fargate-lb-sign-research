# Running the Fargate signing proof

The manual **Commercial AWS proof** workflow builds all three container images from a recursive checkout, provisions a disposable CloudFormation stack, runs Chromium in that VPC, downloads verified evidence and deletes the stack. A successful job produces four viewport recordings and four JSON summaries. GovCloud verification requires its own run and region-specific setup.

## Open the two live demos on the internet

[Check the live session index for the two AWS links and closing time](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md). The index shows when the demos are offline.

A maintainer can start a one-hour or 72-hour public session in a connected commercial sandbox. Each visitor uploads the 36 MiB fixture directly to Amazon S3. The HTTPS address belongs to API Gateway. Its VPC link forwards signing requests through the internal ALB to Fargate tasks A and B. A personal domain, VPN and local server are unnecessary.

1. Connect the sandbox role as described below. Choose a paid session only if its variable costs are acceptable. AWS Budgets sends delayed alerts. On-demand Fargate, load balancing, IPv4, requests, and storage continue accruing charges until their resources stop or are deleted. [AWS Budgets update frequency](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)
2. Dispatch the **Commercial AWS proof** workflow on `main` with operation **public-demo**. Select **72** viewing hours for a three-day session. The default is **1** hour. The three-day CLI command is `gh workflow run proof.yml --ref main -f operation=public-demo -f viewing_hours=72`. [Open the workflow](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/workflows/proof.yml)
3. Open the new run. The Fargate browser first verifies the four scenarios through the public HTTPS origin. A second browser on a GitHub-hosted runner verifies both handoffs from outside the VPC. After both checks pass, the **publish** job arms the AWS timer and posts **Before · EvaporateJS**, **After · Sublimate** and the UTC deadline in the run summary. The live session index publishes the same links, deadline and AWS menu. Share the index to give visitors a stable GitHub address across sessions.
4. Click **Upload fixture** in each app. Evaporate should show five accepted parts and S3's sixth-part rejection. Sublimate should show part 6 in task B's accepted column and a resolved upload. The proof artifacts include the downloaded file hash.
5. At the published deadline, an AWS EventBridge rule invokes a Lambda function that closes the public API stage, scales both Fargate services to zero and removes the load balancer. The rule has one-minute resolution. The hourly **Commercial AWS proof** workflow checks the live index at minute 17, deletes the expired stack and its bucket contents, and then marks the index closed. GitHub can delay scheduled runs. Check the cleanup run for confirmation. [GitHub scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

The live index reserves one public session before provisioning. A second launch stops before creating AWS resources. Startup has a two-hour timeout for recovery after a cancellation. A failed proof, public check or publication starts cleanup immediately. If deletion fails, the reservation stays in place and hourly runs retry. To close early or retry manually, use the original run ID and attempt in the [cleanup command](#clean-up-an-interrupted-run).

The public mode adds an HTTP API, a VPC link, and an ingress rule scoped to that link. API Gateway forwards the viewer host and the original path, preserving the apps' same-origin cookie and POST checks. The bucket accepts the generated public HTTPS origin for CORS. The API's default throttle is 10 requests/second with a burst of 25. Fixture bytes travel directly to S3. The fixed-duration session and throttling reduce expected costs. AWS billing can still exceed a budget. [Private ALB integrations](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-private.html)

## Prepare a commercial AWS sandbox

Use a dedicated sandbox account and a region with two available AZs, Fargate and application load balancers. The stack uses a VPC, two public subnets for outbound connectivity, an **internal** ALB, ECR, private S3 storage, CloudWatch Logs and three Fargate tasks. Budget for these resources and public IPv4 addresses until cleanup finishes.

The research repository uses `us-east-2` and the role name `SublimateProofGitHubActions`. An account administrator with AWS CLI, jq, GitHub CLI and repository administration access can connect an approved sandbox deployment policy in one command.

```sh
AWS_PROFILE=sandbox infra/connect-sandbox.sh "$DEPLOYMENT_POLICY_ARN"
```

Use the ARN of a customer-managed policy in that sandbox. Its required services and operations are listed below. The helper reuses the account's GitHub OIDC provider or creates it, deploys the named role, and sets the two GitHub variables from the verified stack output. To remove the role, delete the `SublimateProofGitHubAccess` stack. The account's shared OIDC provider has a separate lifecycle. [Role template](../infra/sandbox-role.yaml)

For an already provisioned sandbox role, set the two repository variables below. Its trust policy must identify the GitHub issuer, the STS audience and this repository's default branch. Substitute the sandbox account ID.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {"Federated": "arn:aws:iam::<account-id>:oidc-provider/token.actions.githubusercontent.com"},
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": "repo:AndrewHYi@3378171/nr-fargate-lb-sign-research@1487620215:ref:refs/heads/main"
      }
    }
  }]
}
```

The subject above matches the immutable owner and repository IDs returned by GitHub for this repository.

The deployment role needs CloudFormation change-set, deployment, resource inspection and deletion permissions for `sublimate-proof-*` stacks. CloudFormation uses that role to manage the resources declared by the template, including networking, load balancing, ECS, ECR, CloudWatch Logs, IAM task/execution roles and S3. Allow creation and removal of their policies and tags, and `iam:PassRole` to ECS tasks for the stack roles. Precreate the ECS and Elastic Load Balancing service-linked roles or grant permission to create those two service-linked roles. For public sessions also allow management of the stack’s API Gateway HTTP API, routes, stage, integration and VPC link, plus its API Gateway VPC-link service-linked role if it does not already exist. The AWS timer uses an EventBridge scheduled rule, Lambda function, invocation permission, log group and scoped execution role. The publish job needs `events:ListTargetsByRule`, `events:PutRule` and `events:DescribeRule` on the run’s expiry rule. The workflow also logs in to ECR and pushes images, launches and monitors the proof task, downloads the evidence, and stops services, aborts incomplete uploads and empties the stack-owned S3 paths during cleanup. Use the stack's resource list and the two scripts as the operation inventory when scoping a sandbox policy. [Stack resources](../infra/proof.yaml) · [Proof commands](../infra/run-proof.sh) · [Cleanup commands](../infra/cleanup.sh) · [AWS OIDC setup](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)

Set these **Actions repository variables** in the parent repository:

| Variable | Value |
| --- | --- |
| `AWS_PROOF_ROLE_ARN` | ARN of the provisioned sandbox role |
| `AWS_PROOF_REGION` | Commercial region, for example `us-east-2` |
| `AWS_PROOF_TASK_BOUNDARY_ARN` | Optional account-owned permissions boundary for the generated ECS roles and public shutdown Lambda role. Set this when the deployment policy requires it for `iam:CreateRole`. |

When using the approved-template deployment path, also set `AWS_PROOF_TEMPLATE_URL` to the approved S3 CloudFormation template URL and `AWS_PROOF_CFN_ROLE_ARN` to its CloudFormation execution role. The template must include the public shutdown rule and function.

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

The fixture is 36 MiB in six 6 MiB parts. Byte `i` equals `i % 251`. Its SHA-256 is `1e2dd1864efa43fa8b6ed4263d9bd4c992c2d1891cfff5dce0e94c289707d69a`. The runner associates each completed S3 PUT with its successful signing response, using the actual signature and, for Sublimate, the full presigned URL in memory. It reads the failure code from S3's XML and checks for an S3 request ID. Only allowlisted public fields enter the summary. The recording shows the demo viewport and its synthetic file and key. The runner exports all four cases together after their assertions pass.

Download the successful run's artifact before its 30-day expiry. From the parent checkout, import the verified files and regenerate the two recording indexes:

```sh
run=123456789-1    # replace with GITHUB_RUN_ID-GITHUB_RUN_ATTEMPT
artifact_dir=$(mktemp -d)
gh run download "${run%-*}" --name "commercial-aws-proof-$run" --dir "$artifact_dir"
node proof/import.mjs "$run" "$artifact_dir"
git -C demos/evaporate status --short
git -C demos/sublimate status --short
```

Review the eight files, then commit and push each demo's `recordings/` changes to its own repository and update the two submodule pointers in the parent. Publishing the two matching submodule pins on the parent's default branch switches the comparison page to the imported Fargate videos, S3 receipts and workflow run. The importer checks all summaries and recording headers before copying, rejects conflicts with existing recordings, and adds direct links to each demo index. The GitHub deployment token has read access to source and publishes the workflow artifact.

## Clean up an interrupted run

The workflow uses a separate cleanup job with a fresh OIDC session, including after test failures. If a run was cancelled, timed out, or cleanup failed, dispatch the cleanup operation with the **original run and attempt**:

```sh
gh workflow run proof.yml --ref main -f operation=cleanup -f cleanup_run=123456789-1
```

Alternatively, use AWS CLI v2 and jq with an authorized session for the same sandbox account and region:

```sh
AWS_REGION=us-east-2 infra/cleanup.sh 123456789-1
```

The script verifies the stack tags and run parameter, stops the runner and services, aborts open uploads in its run prefix, deletes fixture and evidence keys and waits for stack deletion. The ECR repository deletes its own images with the stack. Repeating the command after deletion succeeds. A missing stack in a different region will also report absent, so check the original workflow's region. If cleanup reports a CloudFormation operation in progress, wait for that operation and rerun the same command.
