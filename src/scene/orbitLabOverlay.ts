// Dedicated Three.js renderer adapter for astrodynamics SI trajectories and animated probe playback.
// Keeps Three.js strictly outside src/sim/astrodynamics/ (preserving the pure float64 SI
// simulation vs. scene-unit boundary documented in docs/physics-bridge.md).

import * as THREE from 'three';
import { sceneDistance } from '../data/bodies';
import { toScene } from '../planets/planet';
import { AU_M, type ExperimentReport, type Vec3 } from '../sim/astrodynamics';

const MIN_PLANET_CLEARANCE_RADII = 1.16;
const HELIO_MARKER_RADIUS = 0.72;
const PLANET_MARKER_RADIUS = 0.045;
const HELIO_PROBE_RADIUS = 0.92;
const PLANET_PROBE_RADIUS = 0.058;
const IDENTITY_QUAT = new THREE.Quaternion();

function mapHeliocentricM(pM: Vec3, out: THREE.Vector3): THREE.Vector3 {
  const xAu = pM[0] / AU_M;
  const yAu = pM[1] / AU_M;
  const zAu = pM[2] / AU_M;
  const rAu = Math.hypot(xAu, yAu, zAu);
  if (rAu <= 0) return out.set(0, 0, 0);
  return toScene([xAu, yAu, zAu], out).multiplyScalar(sceneDistance(rAu) / rAu);
}

function mapPlanetNormalized(pM: Vec3, hostRadiusM: number, out: THREE.Vector3): THREE.Vector3 {
  return toScene([pM[0] / hostRadiusM, pM[1] / hostRadiusM, pM[2] / hostRadiusM], out);
}

/**
 * Draws float64 SI astrodynamics tracks, departure/arrival markers, and an animated 3D spacecraft
 * probe onto the SolarSystem Three.js scene.
 */
export class OrbitLabOverlay {
  readonly group = new THREE.Group();
  private frame: 'heliocentric' | 'planet' = 'heliocentric';
  private hostBodyId = 'sun';
  /** Uniform multiplier applied on top of the host planet's visual radius so low orbits clear the atmosphere shell. */
  private planetClearanceScale = 1;
  private probeGroup: THREE.Group | null = null;
  private playbackTimes: number[] = [];
  private playbackPoints: THREE.Vector3[] = [];
  private readonly disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  constructor() {
    this.group.name = 'astrodynamics-lab-overlay';
    // Stay hidden until AstrodynamicsLab commits a validated Worker report.
    this.group.visible = false;
  }

  get activeFrame(): 'heliocentric' | 'planet' {
    return this.frame;
  }

  get activeHostBodyId(): string {
    return this.hostBodyId;
  }

  setVisible(visible: boolean) {
    this.group.visible = visible;
  }

  setReport(report: ExperimentReport) {
    this.clearMeshes();
    this.frame = report.frame;
    this.hostBodyId = report.hostBodyId;
    this.planetClearanceScale = 1;

    if (report.frame === 'planet') {
      let minRatio = Number.POSITIVE_INFINITY;
      for (const track of report.tracks) {
        for (const p of track.positionsM) {
          const ratio = Math.hypot(p[0], p[1], p[2]) / report.hostRadiusM;
          if (ratio > 0 && ratio < minRatio) minRatio = ratio;
        }
      }
      if (Number.isFinite(minRatio) && minRatio < MIN_PLANET_CLEARANCE_RADII) {
        this.planetClearanceScale = MIN_PLANET_CLEARANCE_RADII / minRatio;
      }
    } else {
      this.group.position.set(0, 0, 0);
      this.group.quaternion.copy(IDENTITY_QUAT);
      this.group.scale.setScalar(1);
    }

    const tmp = new THREE.Vector3();
    for (let i = 0; i < report.tracks.length; i++) {
      const track = report.tracks[i];
      if (track.positionsM.length < 2) continue;
      const positions = new Float32Array(track.positionsM.length * 3);
      for (let k = 0; k < track.positionsM.length; k++) {
        if (report.frame === 'heliocentric') {
          mapHeliocentricM(track.positionsM[k], tmp);
        } else {
          mapPlanetNormalized(track.positionsM[k], report.hostRadiusM, tmp);
        }
        positions[k * 3] = tmp.x;
        positions[k * 3 + 1] = tmp.y;
        positions[k * 3 + 2] = tmp.z;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({
        color: track.colorHex,
        transparent: true,
        opacity: i === 0 && report.tracks.length > 1 ? 0.72 : 0.95,
        depthWrite: false,
      });
      const line = new THREE.Line(geometry, material);
      line.frustumCulled = false;
      this.group.add(line);
      this.disposables.push(geometry, material);
    }

    if (report.markers?.length) {
      const markerRadius = report.frame === 'heliocentric' ? HELIO_MARKER_RADIUS : PLANET_MARKER_RADIUS;
      const sphereGeo = new THREE.SphereGeometry(markerRadius, 16, 12);
      this.disposables.push(sphereGeo);
      for (const marker of report.markers) {
        const material = new THREE.MeshBasicMaterial({ color: marker.colorHex });
        this.disposables.push(material);
        const mesh = new THREE.Mesh(sphereGeo, material);
        if (report.frame === 'heliocentric') {
          mapHeliocentricM(marker.positionM, mesh.position);
        } else {
          mapPlanetNormalized(marker.positionM, report.hostRadiusM, mesh.position);
        }
        this.group.add(mesh);
      }
    }

    // Precompute scene-space playback waypoints and create the animated spacecraft beacon
    const samples = report.playback.samples;
    if (samples.length >= 2) {
      this.playbackTimes = samples.map((s) => s.tNorm);
      this.playbackPoints = samples.map((s) =>
        report.frame === 'heliocentric'
          ? mapHeliocentricM(s.positionM, new THREE.Vector3())
          : mapPlanetNormalized(s.positionM, report.hostRadiusM, new THREE.Vector3()),
      );

      const probeRadius = report.frame === 'heliocentric' ? HELIO_PROBE_RADIUS : PLANET_PROBE_RADIUS;
      const coreGeo = new THREE.OctahedronGeometry(probeRadius, 0);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
      const haloGeo = new THREE.SphereGeometry(probeRadius * 1.65, 16, 12);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xffc864,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      this.disposables.push(coreGeo, coreMat, haloGeo, haloMat);

      const probe = new THREE.Group();
      probe.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(haloGeo, haloMat));
      probe.position.copy(this.playbackPoints[0]);
      this.group.add(probe);
      this.probeGroup = probe;
    }
  }

  /** Smoothly position the 3D spacecraft probe at normalized trajectory progress tNorm in [0, 1]. */
  setPlaybackProgress(tNorm: number) {
    const probe = this.probeGroup;
    const n = this.playbackPoints.length;
    if (!probe || n < 2) return;

    const clamped = Math.min(1, Math.max(0, tNorm));
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (this.playbackTimes[mid] <= clamped) lo = mid;
      else hi = mid;
    }
    const t0 = this.playbackTimes[lo];
    const t1 = this.playbackTimes[hi];
    const alpha = t1 > t0 ? (clamped - t0) / (t1 - t0) : 0;
    probe.position.lerpVectors(this.playbackPoints[lo], this.playbackPoints[hi], alpha);
    probe.rotation.y = clamped * Math.PI * 6;
  }

  /** Align planet-centered orbital tracks with the host planet's world position, spin axis, and visual radius. */
  syncHost(worldPosition: THREE.Vector3, axisOrientation: THREE.Quaternion, visualRadius: number) {
    if (this.frame !== 'planet') return;
    this.group.position.copy(worldPosition);
    this.group.quaternion.copy(axisOrientation);
    this.group.scale.setScalar(visualRadius * this.planetClearanceScale);
  }

  private clearMeshes() {
    this.group.clear();
    this.probeGroup = null;
    this.playbackTimes = [];
    this.playbackPoints = [];
    for (const item of this.disposables) item.dispose();
    this.disposables.length = 0;
  }

  dispose() {
    this.clearMeshes();
    this.group.removeFromParent();
  }
}
