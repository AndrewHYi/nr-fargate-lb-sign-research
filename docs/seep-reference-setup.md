# Set up a completed Seep uploader

The [Seep starter](https://github.com/AndrewHYi/seep#get-started) has nine methods for a candidate to implement. To try a finished solution immediately, open **Candidate implementations**, choose either entry and click **Upload test image**. Each entry runs in a browser-local signing and storage simulator. [Live AWS demo session](https://github.com/AndrewHYi/nr-fargate-lb-sign-research/blob/live-fargate/README.md) · [Gallery between sessions](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html)

## Install one implementation

Both submissions export the same package, `@sublimate-demo/seep`. Use Git, Node.js 24 and npm. From your browser app's project directory, run the command for the implementation you want.

**Seep without dependencies** uses browser APIs for the upload. [Reviewed submission](https://github.com/AndrewHYi/seep/pull/4)

```sh
npm install 'git+https://github.com/AndrewHYi/seep.git#3daa68b41125917e83b37c6c8d7f90bb6dbce805'
```

**Seep with libraries** bundles its reviewed dependencies into the browser module. [Reviewed submission](https://github.com/AndrewHYi/seep/pull/6)

```sh
npm install 'git+https://github.com/AndrewHYi/seep.git#821a67b89542d7c1c82759c31a920f448654c283'
```

## Upload a file

For your own app, supply a same-origin backend that implements Seep's signing contract. In this example `/api/uploads` is the base for `/start`, `/sign`, `/complete` and `/abort`. The backend issues a URL and SHA-256 checksum for each part. Storage must accept the checksum header and expose the quoted `ETag` to the browser. [Signer contract](https://github.com/AndrewHYi/seep#signer-contract)

```js
import Seep from '@sublimate-demo/seep';

const uploader = new Seep();
uploader.setup({ endpoint: '/api/uploads' });

export function upload(file) {
  return uploader.add({ name: file.name, file });
}

export function cancelUpload() {
  return uploader.cancel();
}
```

Call `upload(file)` with a nonempty browser `File` from a file input. Success resolves with the backend's object key. To cancel during transfer, call `cancelUpload()`. After the backend acknowledges cleanup, the upload promise rejects with `AbortError`.
