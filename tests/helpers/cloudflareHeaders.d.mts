export type { CloudflareHeaderEntry, CloudflareHeaderRule } from '../../scripts/cloudflare-headers.mjs';
export { cloudflareHeadersForPath, parseCloudflareHeaders } from '../../scripts/cloudflare-headers.mjs';

export function readCloudflareHeaders(root: string): string;
