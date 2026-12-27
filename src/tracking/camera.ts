import { solarSearch } from './solarPolicy';
import { handProfile } from './handProfile';
import type { Config } from '../config';
import { cameraEvents } from '../performance/cameraEvents';

export type CameraError = 'unsupported' | 'insecure' | 'denied' | 'not-found' | 'disconnected' | 'unknown';

/** Hint at a source near the worker input size. Keep native camera fallbacks
 * available and never change the default Full or desktop request. */
export function cameraConstraints(cfg: Config['camera'], ua: string, search: string, solarAuto = false): MediaTrackConstraints {
  if (solarAuto) search = solarSearch(ua, search);
  const params = new URLSearchParams(search);
  const models = params.getAll('handModel');
  const compact = handProfile(ua, search).redmi && models.length === 1 && models[0].toLowerCase() === 'lite'
    && params.getAll('handWorker').length === 1 && ['auto', 'cpu', 'gpu'].includes(params.get('handWorker') ?? '');
  return {
    width: { ideal: compact ? Math.min(cfg.width, 480) : cfg.width },
    height: { ideal: compact ? Math.min(cfg.height, 360) : cfg.height },
    ...(compact ? { frameRate: { ideal: 24 } } : {}),
    facingMode: 'user',
  };
}

export interface CameraHandle {
  readonly stream: MediaStream;
  isLive(): boolean;
  dispose(): void;
}

/**
 * @param onEnded called if the camera goes away later (unplugged, revoked,
 *   taken by another app), so the UI can fall back to keyboard mode.
 * @param sessionId the tracking session asking, for the debug diagnostics' event log only.
 */
export async function startCamera(video: HTMLVideoElement, cfg: Config['camera'], onEnded: () => void, signal?: AbortSignal, sessionId = 0, solarAuto = false): Promise<CameraHandle> {
  signal?.throwIfAborted();
  if (!window.isSecureContext) throw cameraError('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw cameraError('unsupported');

  let stream: MediaStream;
  const requestId = cameraEvents.request(sessionId);
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: cameraConstraints(cfg, navigator.userAgent, window.location?.search ?? '', solarAuto),
    });
  } catch (e) {
    const name = (e as DOMException).name;
    const code: CameraError = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied'
      : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'not-found' : 'unknown';
    cameraEvents.rejected(requestId, code);
    throw cameraError(code);
  }

  let disposed = false;
  const tracks = stream.getTracks();
  const videoTracks = stream.getVideoTracks();
  cameraEvents.resolved(requestId, tracks);
  const ended = (e: Event) => {
    cameraEvents.ended(e.target as MediaStreamTrack);
    onEnded();
  };
  const camera: CameraHandle = {
    stream,
    isLive: () => !disposed && videoTracks.length > 0 && videoTracks.every((track) => track.readyState === 'live'),
    dispose() {
      if (disposed) return;
      disposed = true;
      signal?.removeEventListener('abort', camera.dispose);
      for (const track of videoTracks) track.removeEventListener('ended', ended);
      for (const track of tracks) {
        track.stop();
        cameraEvents.stopped(track);
      }
      // An older startup must never pause or detach a newer preview.
      if (video.srcObject === stream) {
        video.pause();
        video.srcObject = null;
      }
    },
  };
  for (const track of videoTracks) track.addEventListener('ended', ended, { once: true });
  signal?.addEventListener('abort', camera.dispose, { once: true });
  try {
    signal?.throwIfAborted(); // getUserMedia itself cannot be aborted; release a late stream here.
    if (!camera.isLive()) throw cameraError('disconnected');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    signal?.throwIfAborted();
    if (!camera.isLive()) throw cameraError('disconnected');
    return camera;
  } catch (e) {
    camera.dispose();
    throw e;
  }
}

function cameraError(code: CameraError) {
  return Object.assign(new Error(code), { code });
}

export function cameraErrorCode(e: unknown): CameraError {
  return (e as { code?: CameraError } | null)?.code ?? 'unknown';
}
