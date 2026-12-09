export interface ChangelogHeading {
  version: string;
  date: string;
}

export interface ReleaseCheckOptions {
  tag?: string | null;
  checkDist?: boolean;
}

export interface ReleaseCheckResult {
  ok: boolean;
  version: string;
  changelog: ChangelogHeading | null;
  tag: string | null;
  dist: { scannedFiles: number; jsFiles: number } | null;
  errors: string[];
}

export function parseTopChangelogHeading(markdown: string): ChangelogHeading | null;
export interface VercelHeaderConfig {
  headers?: Array<{ source?: string; headers?: Array<{ key: string; value: string }> }>;
}

export const SECURITY_HEADERS: readonly string[];
export function findCatchAllHeaders(vercelConfig: VercelHeaderConfig): Map<string, string>;
export function checkSecurityHeaderMap(headers: ReadonlyMap<string, string>, label: string): string[];
export function checkVercelSecurityHeaders(vercelConfig: VercelHeaderConfig): string[];
export function cloudflarePageHeaders(cloudflareRaw: string): Map<string, string>;
export function checkCloudflareSecurityHeaders(cloudflareRaw: string): string[];
export function compareHostSecurityHeaders(vercelConfig: VercelHeaderConfig, cloudflareRaw: string): string[];
export function checkRelease(root: string, options?: ReleaseCheckOptions): ReleaseCheckResult;
export function parseCliArgs(argv: string[]): { tag: string | null; checkDist: boolean };
