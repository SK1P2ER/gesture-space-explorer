export interface HostReport {
  origin: string;
  /** The entry script `/` loads, such as /assets/index-AbC123.js. */
  entry: string | null;
  scripts: number;
  robots: string | null;
  headers: Map<string, string>;
  errors: string[];
}

export interface VerifyHostsOptions {
  fetchImpl?: typeof fetch;
  /** Security headers every host must send (lowercase names), usually vercel.json's. */
  expected?: ReadonlyMap<string, string> | null;
  /** A version string the entry script must contain. */
  version?: string | null;
}

export function inspectHost(origin: string, options?: VerifyHostsOptions): Promise<HostReport>;
export function verifyHosts(
  origins: readonly string[],
  options?: VerifyHostsOptions,
): Promise<{ ok: boolean; hosts: HostReport[]; errors: string[] }>;
export function parseCliArgs(argv: string[]): { origins: string[]; version: string | null };
