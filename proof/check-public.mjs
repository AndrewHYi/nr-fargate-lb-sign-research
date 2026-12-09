import {checkSessionGallery} from './check-session-gallery.mjs';
import {chromium} from 'playwright';
import {checkUploads} from './check-uploads.mjs';
import {proofOrigin} from './evidence.mjs';
import {readCatalog} from './matrix.mjs';

const region = process.env.AWS_REGION;
const origin = proofOrigin(process.argv[2], region);
if (!origin.startsWith('https:')) throw Error('Expected the public HTTPS demo endpoint');
await checkUploads(chromium, origin + '/a/evaporate/?scenario=cross', {catalog: await readCatalog(), region});
await checkSessionGallery(chromium, origin);
