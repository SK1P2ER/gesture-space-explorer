export const MEDIAPIPE_VERSION: string;
export const BASELINE_SHA256: string;
export const FORBIDDEN_TELEMETRY_HOST: string;
export const LOGGER_ANCHOR: string;
export const LOGGER_REPLACEMENT: string;

export function sha256(bytes: Uint8Array | string): string;
export function patchMediaPipeSource(
  bytes: Uint8Array | string,
  options?: { skipBaselineCheck?: boolean },
): { source: string; sha256: string };
