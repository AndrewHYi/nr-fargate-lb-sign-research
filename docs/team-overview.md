# Browser uploads behind a Fargate load balancer

I'd like us to answer one question before we choose an uploader. If task A starts the upload and task B signs a later part, can the browser finish the file?

Evaporate takes the access key ID and session token from its initial configuration and asks a signing endpoint for a signature on each request. Two tasks can share an IAM role and hold different temporary credentials. If the signing task changes, S3 can receive a signature calculated with a different key from the one the browser identified. [Upstream report](https://github.com/TTLabs/EvaporateJS/issues/468)

Sublimate moves the complete signing operation into the backend. The server authorizes the destination, starts a multipart upload and returns short-lived URLs for small batches of parts. Each URL carries credentials and a signature from the same task. The browser still sends the file directly to S3. A Rails controller could implement the same HTTP contract as the Node demo.

I want to see four things in the comparison. First, the stock uploader should work on one task. Second, the mixed-task stock run should show both a successful signing response and the error S3 returned. Third, we should be able to download the mixed-task Sublimate upload and match its SHA-256 to the source. Finally, cancelling should reject the browser promise and leave neither an object nor an unfinished multipart upload in S3.

We need the consuming team to check the completion callback against its application, confirm whether using the SDK on the server meets the ticket, and say whether an upload must survive a closed tab. The initial proof targets commercial AWS. GovCloud needs an environment-specific run.
