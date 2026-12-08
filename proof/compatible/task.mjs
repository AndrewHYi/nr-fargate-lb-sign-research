import { once } from 'node:events';
import { S3Client } from '@aws-sdk/client-s3';
import { signerRoutes } from '../../demos/evaporate/server/signer.js';
import { proofServer as legacyServer } from '../../demos/evaporate/server/http.js';
import { sessions as legacySessions } from '../../demos/evaporate/server/sessions.js';
import { uploadRoutes } from '../../demos/sublimate/server/uploads.js';
import { proofServer as fixedServer } from '../../demos/sublimate/server/http.js';
import { sessions as fixedSessions } from '../../demos/sublimate/server/sessions.js';

// The supervisor sends only this task's STS session to its dedicated process.
process.once('message', async ({credentials, endpoint, config, browserS3Origin}) => {
  const s3 = new S3Client({region: config.region, credentials, endpoint, forcePathStyle: true,
    maxAttempts: 1, requestChecksumCalculation: 'WHEN_REQUIRED'});
  const backends = [
    ['evaporate', legacyServer, legacySessions, signerRoutes, ['control', 'cross']],
    ['sublimate', fixedServer, fixedSessions, uploadRoutes, ['success', 'cancel']],
  ];
  const ports = {};
  for (const [demo, server, sessions, routes, scenarios] of backends) {
    const settings = {...config, demo};
    const route = routes({config: settings, s3, sessions: sessions(s3, settings), credentials: async () => credentials});
    const app = server({...settings, scenarios, route: async req => {
      try {
        const result = await route(req);
        // The stock signer validates the portless virtual host Evaporate signed.
        // Interactive browsers reach its loopback adapter through an unprivileged port.
        if (browserS3Origin && demo === 'evaporate' && req.action === 'config') result.s3Origin = browserS3Origin;
        return result;
      }
      catch (error) {
        const name = /^[A-Za-z][A-Za-z0-9]{0,79}$/.test(error.name) ? error.name : 'Error';
        console.error(demo, settings.task, req.action, name, error.$metadata?.httpStatusCode ?? '');
        throw error;
      }
    }});
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    ports[demo] = app.address().port;
  }
  process.send(ports);
});
process.on('disconnect', () => process.exit());
