import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  BASELINE_SHA256,
  FORBIDDEN_TELEMETRY_HOST,
  LOGGER_ANCHOR,
  LOGGER_REPLACEMENT,
  MEDIAPIPE_VERSION,
  patchMediaPipeSource,
  sha256,
} from '../scripts/mediapipe-privacy/patch-mediapipe.mjs';
import { preparePrivateMediaPipe } from '../scripts/mediapipe-privacy/prepare.mjs';
import { verifyDistPrivacy } from '../scripts/verify-dist-privacy.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const installedBundlePath = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'vision_bundle.mjs');

describe('MediaPipe ODML telemetry build-time stripper', () => {
  it('strips the ODML telemetry logger from the pinned @mediapipe/tasks-vision bundle', () => {
    const installedBytes = readFileSync(installedBundlePath);
    expect(sha256(installedBytes)).toBe(BASELINE_SHA256);

    const { source, sha256: outputHash } = patchMediaPipeSource(installedBytes);
    expect(source.toLowerCase()).not.toContain(FORBIDDEN_TELEMETRY_HOST);
    expect(source).not.toContain('setInterval(()=>{this.flush()},6e4)');
    expect(source).toContain(LOGGER_REPLACEMENT);
    expect(outputHash).toBe(sha256(source));
  });

  it('neutralizes Nh as a timer-free no-op that prevents unbounded event buffering', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    try {
      const makeLogger = new Function(`let Nh; ${LOGGER_REPLACEMENT}; return Nh;`) as () => new () => {
        i: unknown[];
        error: boolean;
        close(): void;
        flush(done?: () => void): void;
      };
      const Logger = makeLogger();
      const logger = new Logger();
      expect(setIntervalSpy).not.toHaveBeenCalled();
      expect(logger.i).toEqual([]);
      // MediaPipe's enqueue helper checks `(t = t.m).error || t.i.push(e)`:
      // keeping `error` truthy ensures events are never retained in memory.
      expect(logger.error).toBe(true);

      const flushed = vi.fn();
      logger.flush(flushed);
      expect(flushed).toHaveBeenCalledTimes(1);
      expect(() => logger.close()).not.toThrow();
    } finally {
      setIntervalSpy.mockRestore();
    }
  });

  it('fails loudly when the installed bundle hash differs from the pinned baseline', () => {
    expect(() => patchMediaPipeSource(`${LOGGER_ANCHOR}\n`)).toThrow(/pinned baseline/i);
  });

  it('fails loudly if the logger anchor is missing, duplicated, or another telemetry host remains', () => {
    expect(() => patchMediaPipeSource('const x = 1;', { skipBaselineCheck: true })).toThrow(/exactly one/i);
    expect(() => patchMediaPipeSource(`${LOGGER_ANCHOR};${LOGGER_ANCHOR}`, { skipBaselineCheck: true })).toThrow(
      /exactly one/i,
    );
    expect(() =>
      patchMediaPipeSource(`${LOGGER_ANCHOR};const other="https://${FORBIDDEN_TELEMETRY_HOST}/v2";`, {
        skipBaselineCheck: true,
      }),
    ).toThrow(new RegExp(FORBIDDEN_TELEMETRY_HOST.replace(/\./g, '\\.')));
  });

  it('caches a verified copy without modifying node_modules and detects cache tampering', async () => {
    const tempRoot = mkdtempSync(path.join(tmpdir(), 'gse-mediapipe-privacy-'));
    try {
      const pkgDir = path.join(tempRoot, 'node_modules', '@mediapipe', 'tasks-vision');
      mkdirSync(pkgDir, { recursive: true });
      writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ version: MEDIAPIPE_VERSION }));
      const originalBytes = readFileSync(installedBundlePath);
      const bundleCopy = path.join(pkgDir, 'vision_bundle.mjs');
      writeFileSync(bundleCopy, originalBytes);

      const cachedPath = await preparePrivateMediaPipe(tempRoot);
      expect(cachedPath).toContain(path.join('node_modules', '.cache', 'gse-mediapipe-privacy'));
      expect(readFileSync(cachedPath, 'utf8').toLowerCase()).not.toContain(FORBIDDEN_TELEMETRY_HOST);
      // Installed package remains byte-identical.
      expect(sha256(readFileSync(bundleCopy))).toBe(BASELINE_SHA256);

      // Re-reading a healthy cache succeeds.
      expect(await preparePrivateMediaPipe(tempRoot)).toBe(cachedPath);

      // Tampering with the cache fails loudly instead of silently serving it.
      writeFileSync(cachedPath, '/* tampered */');
      await expect(preparePrivateMediaPipe(tempRoot)).rejects.toThrow(/corrupt/i);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

describe('verifyDistPrivacy', () => {
  it('passes when built JS assets contain zero telemetry host references', () => {
    const tempDist = mkdtempSync(path.join(tmpdir(), 'gse-dist-privacy-ok-'));
    try {
      mkdirSync(path.join(tempDist, 'assets'), { recursive: true });
      writeFileSync(path.join(tempDist, 'index.html'), '<!doctype html><script type="module" src="/assets/index.js"></script>');
      writeFileSync(path.join(tempDist, 'assets', 'index.js'), 'export const ok = true;');
      expect(verifyDistPrivacy(tempDist)).toEqual({ scannedFiles: 2, jsFiles: 1 });
    } finally {
      rmSync(tempDist, { recursive: true, force: true });
    }
  });

  it('rejects built output containing odml.pa.googleapis.com or missing JS assets', () => {
    const tempDist = mkdtempSync(path.join(tmpdir(), 'gse-dist-privacy-bad-'));
    try {
      mkdirSync(path.join(tempDist, 'assets'), { recursive: true });
      expect(() => verifyDistPrivacy(tempDist)).toThrow(/No built JavaScript files/i);

      writeFileSync(
        path.join(tempDist, 'assets', 'handTracker-abc.js'),
        `fetch("https://${FORBIDDEN_TELEMETRY_HOST}/v1/log")`,
      );
      expect(() => verifyDistPrivacy(tempDist)).toThrow(/assets\/handTracker-abc\.js/);
    } finally {
      rmSync(tempDist, { recursive: true, force: true });
    }
  });
});
