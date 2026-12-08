import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BASELINE_SHA256, MEDIAPIPE_VERSION, patchMediaPipeSource, sha256 } from './patch-mediapipe.mjs';

const SCHEMA = 1;

async function plainDirectory(directory) {
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`MediaPipe privacy cache requires a plain directory: ${directory}`);
  }
}

async function ensureDirectory(directory) {
  try {
    await mkdir(directory);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  await plainDirectory(directory);
}

async function readVerifiedFile(filePath, expectedSha256) {
  let info;
  try {
    info = await lstat(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new Error(`MediaPipe privacy cache entry is not a regular file: ${filePath}`);
  }
  const actual = sha256(await readFile(filePath));
  if (actual !== expectedSha256) {
    throw new Error(`MediaPipe privacy cache entry is corrupt (expected ${expectedSha256}, got ${actual}): ${filePath}`);
  }
  return filePath;
}

/**
 * Return the path to a hash-verified, telemetry-stripped ESM copy of
 * `@mediapipe/tasks-vision` under `node_modules/.cache/gse-mediapipe-privacy/`.
 * Never modifies the installed npm package.
 */
export async function preparePrivateMediaPipe(root) {
  const projectRoot = await realpath(root);
  const nodeModules = path.join(projectRoot, 'node_modules');
  await plainDirectory(nodeModules);

  const packageRoot = path.join(nodeModules, '@mediapipe', 'tasks-vision');
  const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'));
  if (pkg.version !== MEDIAPIPE_VERSION) {
    throw new Error(
      `Installed @mediapipe/tasks-vision version (${pkg.version}) differs from pinned privacy baseline (${MEDIAPIPE_VERSION})`,
    );
  }

  const entryBytes = await readFile(path.join(packageRoot, 'vision_bundle.mjs'));
  const { source, sha256: expectedSha256 } = patchMediaPipeSource(entryBytes);

  const key = sha256(JSON.stringify({ schema: SCHEMA, baseline: BASELINE_SHA256, output: expectedSha256 }));
  const cacheParent = path.join(nodeModules, '.cache');
  await ensureDirectory(cacheParent);
  const cacheRoot = path.join(cacheParent, 'gse-mediapipe-privacy');
  await ensureDirectory(cacheRoot);

  const targetPath = path.join(cacheRoot, `vision_bundle-${key.slice(0, 16)}.mjs`);
  const existing = await readVerifiedFile(targetPath, expectedSha256);
  if (existing !== null) return existing;

  const tempPath = path.join(cacheRoot, `.vision_bundle-${key.slice(0, 16)}-${randomUUID()}.tmp`);
  await writeFile(tempPath, source, { encoding: 'utf8', flag: 'wx' });
  try {
    await link(tempPath, targetPath);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    await unlink(tempPath).catch(() => {});
  }

  const published = await readVerifiedFile(targetPath, expectedSha256);
  if (published === null) throw new Error(`MediaPipe privacy cache entry disappeared: ${targetPath}`);
  return published;
}
