# Amazon S3 expects the part checksum in a signed header

Contributor: Independent demo reviewer and Codex

Status: finding

## Alternatives

The pinned JavaScript SDK can place the SHA-256 checksum in the presigned URL query or include it in the signed HTTP headers. The original MinIO adapter copied the query checksum into a header for the incoming PUT.

## Rationale

A controlled test sent the same 64-byte part three ways to one private Amazon S3 multipart upload in us-east-2. The query-only PUT returned 400 InvalidRequest. Adding a header to that same URL returned 403 AccessDenied. Presigning the header and sending its value returned 200. Completion succeeded and an independent download matched all 64 bytes. The demo now binds the checksum in the presigner and passes it to the browser, and the local adapter forwards the browser request without adding a checksum.

## Evidence

The [signer and HTTP contract](https://github.com/AndrewHYi/sublimate-fargate-demo/blob/main/docs/http-api.md) and [browser transport tests](https://github.com/AndrewHYi/sublimate) exercise this request shape. The small S3 test used AWS SDK for JavaScript v3.1186. Its test buckets were emptied and removed. The Fargate workflow separately verifies the complete 36 MiB upload.
