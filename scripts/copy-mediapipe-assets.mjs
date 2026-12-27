// Copies MediaPipe WASM + the hand model into public/ under versioned paths,
// so they can be served with `immutable` cache headers and work offline.
// Runs on postinstall and prebuild. Fails loudly: never deploy without WASM.
//
// Only the promise-based fs APIs are used: on Windows the sync recursive
// helpers (cpSync/rmSync) crash the process (0xC0000409) or silently no-op
// when the path contains non-ASCII characters.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const MODEL_FILE = 'hand_landmarker.v1.task';
const LITE_FILE = 'hand_landmarker.lite.v1.task';
const LITE_SHA256 = '13ba3f685a8a3e92ad018163bb97b4745ebae2e3a5c1161e2c834e596d5495f1';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_SHA256 = 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1';

function fail(msg) {
  console.error(`[copy-mediapipe-assets] ${msg}`);
  process.exit(1);
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// --- WASM ---------------------------------------------------------------
const pkgDir = join(root, 'node_modules', '@mediapipe', 'tasks-vision');
if (!existsSync(pkgDir)) fail('@mediapipe/tasks-vision is not installed. Run `npm ci`.');
const { version } = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));

const wasmSrc = join(pkgDir, 'wasm');
const wasmDest = join(root, 'public', 'mediapipe', version, 'wasm');
if (!existsSync(join(wasmSrc, 'vision_wasm_internal.wasm'))) fail(`WASM not found in ${wasmSrc}`);
await rm(join(root, 'public', 'mediapipe'), { recursive: true, force: true });
await mkdir(wasmDest, { recursive: true });
await cp(wasmSrc, wasmDest, { recursive: true });
// The app takes these (src/tracking/handTracker.ts). Not named .gz: some servers would unpack that on the way.
for (const name of ['vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.wasm']) {
  await writeFile(join(wasmDest, `${name}.gzip`), gzipSync(await readFile(join(wasmSrc, name)), { level: 9 }));
}

// --- Model --------------------------------------------------------------
// Copy the checked-in model from assets/models/. If it is missing, download it
// and verify its digest before use.
const modelSrc = join(root, 'assets', 'models', MODEL_FILE);
if (!existsSync(modelSrc)) {
  console.log(`[copy-mediapipe-assets] downloading ${MODEL_FILE} ...`);
  const res = await fetch(MODEL_URL);
  if (!res.ok) fail(`model download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== MODEL_SHA256) fail('downloaded model checksum mismatch');
  await mkdir(dirname(modelSrc), { recursive: true });
  await writeFile(modelSrc, buf);
}
if (sha256(await readFile(modelSrc)) !== MODEL_SHA256) fail(`${modelSrc} checksum mismatch`);

// The local compatibility build is not interchangeable with the upstream Lite task.
const liteSrc = join(root, 'assets', 'models', LITE_FILE);
if (sha256(await readFile(liteSrc)) !== LITE_SHA256) fail(`${liteSrc} checksum mismatch`);

const modelDest = join(root, 'public', 'models');
await rm(modelDest, { recursive: true, force: true });
await mkdir(modelDest, { recursive: true });
await copyFile(modelSrc, join(modelDest, MODEL_FILE));
await copyFile(liteSrc, join(modelDest, LITE_FILE));

console.log(`[copy-mediapipe-assets] ok: mediapipe ${version}, ${MODEL_FILE}, ${LITE_FILE}`);
