import { createHash } from 'node:crypto';

export const MEDIAPIPE_VERSION = '1.1.1';

// SHA-256 of the unmodified npm @mediapipe/tasks-vision@1.1.1/vision_bundle.mjs.
// Refuse any upgrade, line-ending drift or previously modified file rather than
// applying an approximate replacement to another bundle.
export const BASELINE_SHA256 = 'a84921e02321e582484c1f8126d344b5f33b791fa09c640a52e20ee8632068f1';

export const FORBIDDEN_TELEMETRY_HOST = 'odml.pa.googleapis.com';

// Exact minified ODML usage logger class in @mediapipe/tasks-vision@1.1.1.
// MediaPipe creates this unconditionally inside HandLandmarker.createFromOptions
// with no SDK opt-out flag, flushing protobuf usage metrics to Google every 60 s
// and on landmarker.close().
export const LOGGER_ANCHOR =
  // biome-ignore lint/suspicious/noTemplateCurlyInString: exact minified MediaPipe source anchor
  'Nh=class{constructor(t){this.i=[],this.o=new wh,this.l=t??"",this.h=setInterval(()=>{this.flush()},6e4)}close(){void 0!==this.h&&(clearInterval(this.h),this.h=void 0),this.flush()}flush(t,e){if(this.error)e?.("net-send-failed");else if(0===this.i.length)t?.();else{var r=this.i;this.i=[],r=function(t){var e=new Fh;return Fr(e=ar(e,2,ee(1786)),3,t)}(r),r=Ch(r),this.o.send({url:"https://odml.pa.googleapis.com/v1/log",cb:"POST",ma:1e4,body:r,ib:2,bb:{"Content-Type":"application/x-protobuf","x-goog-api-key":this.l},withCredentials:!1},()=>{t?.()},t=>{this.error=Error(`Logging failed with HTTP error: ${t}`),this.i=[],void 0!==this.h&&(clearInterval(this.h),this.h=void 0),e?.("net-send-failed",t)})}}}';

// No-op replacement:
// - `this.error = !0` makes MediaPipe's enqueue helper (`(t=t.m).error||t.i.push(e)`)
//   short-circuit immediately so buffered events never accumulate in memory.
// - No `setInterval` timer and no network transport (`wh`) are created.
export const LOGGER_REPLACEMENT = 'Nh=class{constructor(){this.i=[],this.error=!0}close(){}flush(t){t?.()}}';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function replaceOnce(source, anchor, replacement, label) {
  const first = source.indexOf(anchor);
  if (first === -1 || source.indexOf(anchor, first + anchor.length) !== -1) {
    throw new Error(`Expected exactly one ${label} anchor in @mediapipe/tasks-vision`);
  }
  return source.slice(0, first) + replacement + source.slice(first + anchor.length);
}

/**
 * Strip the hardcoded ODML telemetry logger from @mediapipe/tasks-vision's ESM bundle.
 * Fails loudly if the installed bundle hash differs from the pinned baseline, if the
 * exact logger class does not appear exactly once, or if any telemetry endpoint remains.
 */
export function patchMediaPipeSource(bytes, { skipBaselineCheck = false } = {}) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const actualHash = sha256(buffer);
  if (!skipBaselineCheck && actualHash !== BASELINE_SHA256) {
    throw new Error(
      `Installed @mediapipe/tasks-vision/vision_bundle.mjs hash (${actualHash}) differs from pinned baseline (${BASELINE_SHA256})`,
    );
  }
  const source = buffer.toString('utf8');
  const patched = replaceOnce(source, LOGGER_ANCHOR, LOGGER_REPLACEMENT, 'ODML telemetry logger');
  if (patched.toLowerCase().includes(FORBIDDEN_TELEMETRY_HOST)) {
    throw new Error(`Patched @mediapipe/tasks-vision still contains ${FORBIDDEN_TELEMETRY_HOST}`);
  }
  return { source: patched, sha256: sha256(patched) };
}
