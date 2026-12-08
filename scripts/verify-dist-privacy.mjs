import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FORBIDDEN_TELEMETRY_HOST } from './mediapipe-privacy/patch-mediapipe.mjs';

const SCANNED_EXT_RE = /\.(?:m?js|cjs|html|css)$/i;
const JS_EXT_RE = /\.(?:m?js|cjs)$/i;

function walkFiles(directory) {
  const results = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) results.push(...walkFiles(fullPath));
    else if (entry.isFile()) results.push(fullPath);
  }
  return results;
}

/**
 * Verify that the built `dist/` bundle contains built JavaScript assets and zero
 * references to MediaPipe's hardcoded ODML telemetry host (`odml.pa.googleapis.com`).
 */
export function verifyDistPrivacy(distDir) {
  const allFiles = walkFiles(distDir);
  const scanned = allFiles.filter((filePath) => SCANNED_EXT_RE.test(filePath));
  const jsFiles = scanned.filter((filePath) => JS_EXT_RE.test(filePath));
  if (jsFiles.length === 0) {
    throw new Error(`No built JavaScript files found under ${distDir}`);
  }

  const hits = [];
  for (const filePath of scanned) {
    const content = readFileSync(filePath, 'utf8');
    if (content.toLowerCase().includes(FORBIDDEN_TELEMETRY_HOST)) {
      hits.push(path.relative(distDir, filePath).replace(/\\/g, '/'));
    }
  }
  if (hits.length > 0) {
    throw new Error(`Built output contains forbidden telemetry host ${FORBIDDEN_TELEMETRY_HOST} in: ${hits.join(', ')}`);
  }
  return { scannedFiles: scanned.length, jsFiles: jsFiles.length };
}

const isCli = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const distDir = path.join(root, 'dist');
  const { scannedFiles, jsFiles } = verifyDistPrivacy(distDir);
  console.log(`[privacy] ok: 0 ${FORBIDDEN_TELEMETRY_HOST} hits across ${scannedFiles} built files (${jsFiles} JS)`);
}
