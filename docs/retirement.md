# Retire the signing research sandbox

Perform this once the project owner ends the project. A session deadline closes that session. The account operator retires the reusable connection using short-lived AWS credentials and a repository administrator's GitHub session. The published recordings and GitHub Pages site can continue to serve from GitHub.

## Finish the last session

Before retiring the connection, open the published comparison and confirm it links to the intended final run’s four recordings and four JSON receipts. If that run exists only as a workflow artifact, download it before its 30-day expiry, import and publish the evidence in both demo repositories, update the parent’s pins and verify the comparison page. The proof bucket’s one-day lifecycle makes it unsuitable for archival. [Read and retain the evidence](deployment.md#read-and-retain-the-evidence)

1. Review the [live index](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md) and wait for the final cleanup job or dispatch [cleanup for the original run](deployment.md#clean-up-an-interrupted-run). Run `infra/verify-cleanup.sh RUN_ID-ATTEMPT` in the original account and region. Repeat for any other proof stacks. The index must release its reservation before you disconnect the workflow.
2. Use Bash with AWS CLI v2, jq and gh. Read the connection from the repository and confirm your session matches it before removing anything.

   ```bash
   set -euo pipefail
   export AWS_PROFILE=sublimate-sandbox AWS_REGION=us-east-2 AWS_PAGER=''
   repo=AndrewHYi/nr-fargate-lb-sign-research
   account=$(aws sts get-caller-identity --query Account --output text)
   [[ $(gh variable get AWS_PROOF_REGION --repo "$repo") == "$AWS_REGION" ]]
   [[ $(gh variable get AWS_PROOF_ROLE_ARN --repo "$repo") == "arn:aws:iam::$account:role/SublimateProofGitHubActions" ]]
   ```

3. Disable new launches. Confirm the workflow has finished all jobs and the account has zero live proof stacks. If a run raced the cutoff, re-enable `proof.yml`, finish that run's cleanup and repeat. Preserve the three bootstrap stack IDs from this account for the final check.

   ```bash
   gh workflow disable proof.yml --repo "$repo"
   gh api --paginate "repos/$repo/actions/workflows/proof.yml/runs?per_page=100" --slurp |
     jq -e 'all(.[].workflow_runs[]; .status=="completed")'
   aws cloudformation list-stacks --output json |
     jq -e 'all(.StackSummaries[]; (.StackName|startswith("sublimate-proof-")|not) or .StackStatus=="DELETE_COMPLETE")'
   stack_id() { aws cloudformation describe-stacks --stack-name "$1" --query 'Stacks[0].StackId' --output text; }
   access=$(stack_id SublimateProofGitHubAccess)
   controls=$(stack_id SublimateProofControls)
   guard=$(aws cloudformation list-stacks --output json | jq -r '.StackSummaries[] |
     select(.StackName=="SublimateProofBudgetGuard" and .StackStatus!="DELETE_COMPLETE").StackId')
   ```

## Remove the project resources

1. Read the guard’s original budget name and bound run from CloudFormation. Disarm that exact run if one is recorded. Retire removes just the guard topic subscriber from the USD 15 notification and deletes the guard stack. AWS automatically removes a notification when its last subscriber is removed. Other subscribers, email alerts and the account's USD 20 budget are preserved. If this sandbox never installed the optional guard, omit its commands and its final stack check. [AWS Budgets DeleteSubscriber](https://docs.aws.amazon.com/aws-cost-management/latest/APIReference/API_budgets_DeleteSubscriber.html)

   ```bash
   params=$(aws cloudformation describe-stacks --stack-name "$guard" --query 'Stacks[0].Parameters' --output json)
   BUDGET_NAME=$(jq -er '.[]|select(.ParameterKey=="BudgetName").ParameterValue' <<< "$params")
   export BUDGET_NAME
   run=$(jq -er '.[]|select(.ParameterKey=="ProofRun").ParameterValue' <<< "$params")
   if [[ -n $run ]]; then infra/budget-guard.sh disarm "$run"; fi
   infra/budget-guard.sh retire
   aws budgets describe-budget --region us-east-1 --account-id "$account" --budget-name "$BUDGET_NAME" \
     --query 'Budget.BudgetLimit' --output json | jq -e '.Unit=="USD" and (.Amount|tonumber)==20'
   ```

2. Delete the GitHub access stack before its policy owner. The controls stack can contain multiple template snapshots under `approved/`. Obtain its exact bucket name, verify the bucket has never been versioned, and remove the approved snapshots. An unexpected object outside this prefix or a versioned bucket requires operator inspection before deletion.

   ```bash
   aws cloudformation delete-stack --stack-name "$access"
   aws cloudformation wait stack-delete-complete --stack-name "$access"
   bucket=$(aws cloudformation describe-stacks --stack-name "$controls" --query 'Stacks[0].Outputs' --output json |
     jq -er '.[]|select(.OutputKey=="TemplateBucket").OutputValue')
   [[ $(aws s3api get-bucket-versioning --bucket "$bucket" --expected-bucket-owner "$account" --query Status --output text) == None ]]
   aws s3api list-objects-v2 --bucket "$bucket" --expected-bucket-owner "$account" --output json |
     jq -e 'all(.Contents[]?; .Key|test("^approved/[a-f0-9]{64}\\.yaml$"))'
   aws s3 rm "s3://$bucket/approved/" --recursive --only-show-errors
   aws cloudformation delete-stack --stack-name "$controls"
   aws cloudformation wait stack-delete-complete --stack-name "$controls"
   ```

3. Remove the five proof variables. Leave shared account infrastructure such as the GitHub OIDC provider and AWS service-linked roles under account management.

   ```bash
   for name in AWS_PROOF_REGION AWS_PROOF_ROLE_ARN AWS_PROOF_CFN_ROLE_ARN AWS_PROOF_TASK_BOUNDARY_ARN AWS_PROOF_TEMPLATE_URL; do
     gh variable delete "$name" --repo "$repo"
   done
   ```

4. CloudFormation can leave deregistered ECS task definition revisions in `INACTIVE`. Review the project revisions below, including revisions from earlier sessions. For each one, verify the `Project=SublimateSigningProof` and `ProofRun` tags match its family and deleted run before deleting that exact revision. Repeat the inventory until it is empty. Deletion can take up to 24 hours after the last service deployment is deleted. [ECS task definition deletion](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/delete-task-definition-v2.html)

   ```bash
   for status in ACTIVE INACTIVE DELETE_IN_PROGRESS; do
     aws ecs list-task-definitions --status "$status" --output json |
       jq -r '.taskDefinitionArns[]|select(contains(":task-definition/sublimate-proof-"))'
   done
   # For each verified INACTIVE revision, using its full ARN:
   aws ecs describe-task-definition --task-definition "$revision" --include TAGS --query '{status:taskDefinition.status,tags:tags}'
   aws ecs delete-task-definitions --task-definitions "$revision" --output json |
     jq -e '(.failures|length)==0 and (.taskDefinitions|length)==1'
   ```

## Verify the account and repository

Use the stack IDs saved above. Each must report `DELETE_COMPLETE`; the approved-template bucket and the five repository variables should be absent. Verify the proof workflow is `disabled_manually` and the public index shows the session is closed. A denied request or an unavailable account leaves the corresponding check unverified.

```bash
for id in "$guard" "$access" "$controls"; do
  [[ -n $id ]] || continue
  [[ $(aws cloudformation describe-stacks --stack-name "$id" --query 'Stacks[0].StackStatus' --output text) == DELETE_COMPLETE ]]
  aws cloudformation list-stack-resources --stack-name "$id" --output json |
    jq -e '.StackResourceSummaries | length>0 and all(.[]; .ResourceStatus=="DELETE_COMPLETE")'
done
aws s3api list-buckets --prefix "$bucket" --output json | jq -e --arg bucket "$bucket" 'all(.Buckets[]; .Name!=$bucket)'
gh variable list --repo "$repo" --json name | jq -e 'all(.[]; .name|startswith("AWS_PROOF_")|not)'
gh api "repos/$repo/actions/workflows/proof.yml" --jq '.state'
```
