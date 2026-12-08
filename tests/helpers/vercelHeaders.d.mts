export interface VercelHeader {
  key: string;
  value: string;
}

export interface VercelHeaderRule {
  source: string;
  headers: VercelHeader[];
}

export interface VercelConfig {
  buildCommand?: string;
  headers?: VercelHeaderRule[];
}

export declare function readVercelConfig(root: string): VercelConfig;
export declare function headersForPath(pathname: string, config: VercelConfig): Record<string, string>;
export declare function parseCsp(header: string): Map<string, string[]>;
