// The gallery transfers a private port and the two checked-in source texts.
// The candidate only receives a local Fetch transport and its upload arguments.
addEventListener('message', async event => {
  const { source, file, endpoint } = event.data;
  const port = event.ports[0];
  const pending = new Map();
  let sequence = 0;
  let client;

  // Chromium omits randomUUID in an opaque-origin worker. Keep request IDs
  // available there using the same cryptographically random v4 format.
  crypto.randomUUID ??= () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  };

  function send(type, fields = {}) { port.postMessage({ type, ...fields }); }
  function request(request, body, url) {
    request.signal.throwIfAborted();
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const abort = () => {
        pending.delete(id);
        reject(request.signal.reason);
      };
      request.signal.addEventListener('abort', abort, { once: true });
      pending.set(id, result => {
        request.signal.removeEventListener('abort', abort);
        resolve(result);
      });
      send('request', { id, request: { url, method: request.method, headers: [...request.headers], body } });
    });
  }

  self.fetch = async (resource, init) => {
    const input = new Request(resource, init);
    const body = ['GET', 'HEAD'].includes(input.method) ? null : await input.blob();
    let url = input.url;
    let result = await request(input, body, url);
    let redirected = false;
    if (result.status === 307 && input.redirect !== 'manual') {
      if (input.redirect === 'error') throw new TypeError('Fetch redirect forbidden');
      url = result.headers.Location;
      result = await request(input, body, url);
      redirected = true;
    }
    const response = new Response(result.body, { headers: result.headers, status: result.status });
    Object.defineProperties(response, { url: { value: url }, redirected: { value: redirected } });
    return response;
  };

  port.onmessage = async ({ data }) => {
    if (data.type === 'response') {
      pending.get(data.id)?.(data.response);
      pending.delete(data.id);
    } else if (data.type === 'cancel') {
      try {
        await client.cancel();
        send('cancelled');
      } catch (error) { send('cancel-error', { message: String(error?.message ?? error) }); }
    }
  };
  const moduleUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try {
    const { default: Implementation } = await import(moduleUrl);
    client = new Implementation();
    await client.setup({ endpoint });
    const result = client.add({
      name: file.name, file,
      progress: fraction => send('progress', { fraction }),
      complete: (_response, key) => send('complete-callback', { key }),
      error: message => send('error-callback', { message: String(message) })
    });
    send('started');
    send('resolved', { key: await result });
  } catch (error) {
    send('rejected', { name: String(error?.name ?? 'Error'), message: String(error?.message ?? error) });
  } finally { URL.revokeObjectURL(moduleUrl); }
}, { once: true });
