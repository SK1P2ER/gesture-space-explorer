export interface CloudflareHeaderEntry {
  key: string;
  value: string | null;
  detach: boolean;
}

export interface CloudflareHeaderRule {
  source: string;
  headers: CloudflareHeaderEntry[];
}

export function readCloudflareHeaders(root: string): string;
export function parseCloudflareHeaders(raw: string): CloudflareHeaderRule[];
export function cloudflareHeadersForPath(
  pathname: string,
  rules: readonly CloudflareHeaderRule[],
): Record<string, string>;
