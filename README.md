<!-- public-fargate:47966240822-1 phase=open expires=2026-12-11T02:06:27Z -->
# Live Fargate upload demos

**Viewing window ends at 2026-12-11T02:06:27Z.** Every demo below uses the same image, *vapor-test-card.bmp*. Click **Upload test image** in any demo to send the 36 MiB test card to Amazon S3. After a successful upload, open the S3 image link or share it for up to 15 minutes.

The **Before** demo uses the stock EvaporateJS signer. Every **After** demo uses a complete S3 URL from the task that signs the part.

1. [Before · EvaporateJS](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/a/evaporate/?scenario=cross). Watch task B sign part 6 and S3 reject the PUT.
2. [After · Sublimate](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/a/sublimate/?scenario=success). Watch S3 accept task B’s sixth part and the upload complete.
3. [After · Serial Fetch](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/a/sublimate/?scenario=success&implementation=serial-fetch)
4. [After · Ferrumist](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/a/sublimate/?scenario=success&implementation=ferrumist)
5. [After · EvaporateJS Patched](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/a/sublimate/?scenario=success&implementation=evaporate-patched)

[Open the AWS demo menu](https://o6rhh7568e.execute-api.us-east-2.amazonaws.com/) (baseline pair) · [Verification run](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/actions/runs/47966240822/attempts/1)
