# Replaying the completion response

Contributor: Sublimate test suite

Status: finding

## Alternatives

Treat a lost response as a failed upload, or ask the backend to replay completion for the same upload and ordered part list.

## Rationale

A backend can commit the object before its response reaches the browser. In the loopback test the server commits once and truncates its response. Chromium, Firefox and WebKit recover the backend receipt and each calls complete once.

## Evidence

[Browser regression at the tested library revision](https://github.com/AndrewHYi/sublimate/blob/1b8370246e51710f939a0e1dc07445c33d14e123/e2e/upload.spec.js)
