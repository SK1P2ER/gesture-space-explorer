import { createLocalJWKSet } from 'jose';
import { createWorker, staffAuthorized } from '../../worker/kiosk.mjs';

export { KioskPresence } from '../../worker/presence.mjs';

export default createWorker((request, env) =>
  staffAuthorized(request, env, () => createLocalJWKSet(JSON.parse(env.TEST_JWKS))));
