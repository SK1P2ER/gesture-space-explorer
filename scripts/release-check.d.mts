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
export function checkVercelSecurityHeaders(vercelConfig: {
  headers?: Array<{ source?: string; headers?: Array<{ key: string; value: string }> }>;
}): string[];
export function checkRelease(root: string, options?: ReleaseCheckOptions): ReleaseCheckResult;
export function parseCliArgs(argv: string[]): { tag: string | null; checkDist: boolean };
