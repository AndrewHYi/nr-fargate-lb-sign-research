# Run both demos against local MinIO

From a recursive checkout, run the following on macOS or Linux with Node 22+, npm, Bash, Git and curl. The launcher installs locked dependencies, builds both demo pages, installs Playwright Chromium and downloads the pinned MinIO binary for arm64 or x86_64. Linux needs Chromium's system libraries, available through `npx playwright install-deps chromium` from `proof/` after `npm ci`.

```sh
proof/compatible/run.sh /tmp/signing-comparison
```

Use a fresh output directory each time. Set `HEADED=1` to watch the same four runs in Chromium on a desktop. A completed run writes one WebM recording and one JSON receipt for each scenario. Receipts include the repository revisions, whether each checkout had local changes, and the SHA-256 of each built browser bundle.

| Scenario | What the runner verifies |
| --- | --- |
| `control` | Stock Evaporate uses task A's configuration and signatures. All six parts return 200 and the downloaded 36 MiB object matches the fixture. |
| `cross` | The same browser credentials and five A-signed parts work. The proxy routes signing for part six to B. The signer returns 200, then MinIO rejects the PUT with 403 and `SignatureDoesNotMatch`. The promise rejects and cleanup leaves zero objects and multipart uploads for that key. |
| `success` | Sublimate uses the complete URLs issued by A for parts one through five and B for part six. MinIO accepts all six PUTs. The browser completes the upload and the same downloaded file matches the fixture. |
| `cancel` | After part one succeeds, Playwright holds the other PUTs while it clicks Cancel. The upload promise rejects, the backend aborts, and storage lists zero objects and multipart uploads for that key. |

The app reverse proxy dispatches HTTP requests to two independent Node processes. Both run the existing demo handlers and use distinct MinIO STS sessions with the same bucket policy. The stock browser's access key ID and session token are checked against task A's configuration for every PUT. After MinIO returns the 403, the Evaporate demo explicitly cancels the upload to stop stock retries. The rejected promise and cleanup follow that cancellation. Each Sublimate PUT is matched to the exact presigned URL issued by a task, and the two sets of temporary credentials are compared in memory.

A second loopback proxy copies the AWS SDK's signed `x-amz-checksum-sha256` query parameter into the matching HTTP header. This MinIO release reads multipart SHA-256 checksums from that header. The proxy forwards the original request method, Host, query, signature and body. MinIO checks the signature and content checksum and supplies the HTTP response. Chromium's hostname mapping lets stock Evaporate sign a virtual-hosted address on its default HTTP port while every service listens on an unprivileged ephemeral port.

The runner downloads and hashes both completed objects independently using the S3 API. The fixture contains 37,748,736 bytes with SHA-256 `1e2dd1864efa43fa8b6ed4263d9bd4c992c2d1891cfff5dce0e94c289707d69a`. The runner removes the temporary bucket, disk data and test processes on exit. The MinIO binary stays in the user's cache and its release SHA-256 is rechecked on each run. [Upstream release and binary digests](https://github.com/minio/minio/releases/tag/RELEASE.2025-09-07T16-13-09Z) · [MinIO STS AssumeRole](https://github.com/minio/minio/blob/RELEASE.2025-09-07T16-13-09Z/docs/sts/assume-role.md).

These recordings establish the behavior of the published libraries against a local S3-compatible verifier. The commercial AWS workflow exercises the deployed ALB, Fargate role credentials and Amazon S3. [AWS proof deployment](../../docs/deployment.md).
