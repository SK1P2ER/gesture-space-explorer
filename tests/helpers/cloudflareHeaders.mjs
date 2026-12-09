import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export { cloudflareHeadersForPath, parseCloudflareHeaders } from '../../scripts/cloudflare-headers.mjs';

/** Read public/_headers from a project root directory. */
export function readCloudflareHeaders(root) {
  return readFileSync(resolve(root, 'public/_headers'), 'utf8');
}
