import * as THREE from 'three';
import type { CameraRig } from '../scene/cameraRig';
import type { BodyNode } from '../planets/planet';
import { flybyPose } from './path';
import tourStyles from './tour.css?inline';

const titles = {
  en: ['Flyby','Pause','Resume','Replay','Skip','Drift','Close-up'],
  my: ['ပျံသန်းရန်','ခဏရပ်','ဆက်ရန်','ပြန်ကြည့်','ကျော်ရန်','အလိုအလျောက်','အနီးကပ်'],
  ja: ['飛行開始','一時停止','再開','再生','スキップ','自動旋回','接近'],
};
type Lang = keyof typeof titles;

export function createTour(node:BodyNode, rig:CameraRig) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const host = document.getElementById('saturn-views')!;
  const strip = document.createElement('aside');
  strip.id = 'saturn-tour';
  strip.innerHTML = '<button type="button" data-play></button><button type="button" data-mode></button><i></i>';
  const styles = document.createElement('style');
  styles.textContent = tourStyles;
  document.head.append(styles);
  host.append(strip);
  const [play, mode] = strip.querySelectorAll('button');
  const bar = strip.querySelector('i')!;
  let lang:Lang = 'en', playing = false, paused = false, drift = false, t = 0, played = false;
  let last = 0;
  const center = new THREE.Vector3();
  const r = node.body.radius;
  const pole = new THREE.Vector3(0,1,0).applyQuaternion(node.axis);
  const z = new THREE.Vector3(-.96,.35,-.2).projectOnPlane(pole).normalize();
  const x = new THREE.Vector3().crossVectors(pole,z).normalize();
  const basis = new THREE.Matrix4().makeBasis(x,pole,z);
  const look = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  function draw() {
    const s = titles[lang];
    play.textContent = playing ? (paused ? s[2] : s[1]) : motion.matches ? s[6] : played ? '↻ '+s[3] : '▶ '+s[0]+' · 20s';
    mode.textContent = playing ? s[4] : s[5];
    mode.disabled = !playing && motion.matches;
    mode.setAttribute('aria-pressed',String(drift));
    strip.dataset.state = playing ? paused ? 'paused' : 'playing' : 'idle';
    if (!playing) bar.style.transform = 'scaleX(0)';
  }
  function stop() {
    if (!(drift || playing)) return;
    drift = playing = paused = false;
    draw();
  }
  play.onclick = () => {
    if (motion.matches) {
      rig.setViewDirection(z.clone().addScaledVector(pole,.11));
      rig.zoom(.001);
      rig.settleFraming();
      return;
    }
    drift = false;
    if (playing) paused = !paused;
    else { t = 0; playing = played = true; paused = false; }
    last = performance.now();
    draw();
  };
  mode.onclick = () => { if (playing) stop(); else {drift = !drift; draw();} };
  const outside = (e: Event) => { if (!strip.contains(e.target as Node)) stop(); };
  const suspend = () => {
    if (document.hidden && playing) { paused = true; draw(); }
  };
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('wheel',outside,true);
  document.addEventListener('visibilitychange',suspend);
  host.addEventListener('click',outside,true);
  draw();
  return {
    stop,
    get paused(){return playing && paused;},
    update(dt:number,active:boolean,language:Lang) {
      if (!active || motion.matches) stop();
      if (lang !== language || mode.disabled !== motion.matches) { lang=language; draw(); }
      if (active && drift) rig.rotate(.018*dt,0);
    },
    // The underlying manual rig continues to update. Override only this frame's pose.
    apply() {
      if (!playing) return 0;
      const now = performance.now();
      if (!paused) t += (now-last)*.001;
      last = now;
      if (t >= 20) { stop(); return 0; }
      const {eye,target} = flybyPose(t);
      const blend = THREE.MathUtils.smoothstep(Math.min(t,20-t),0,1.75);
      node.mesh.getWorldPosition(center);
      eye.applyMatrix4(basis).multiplyScalar(r).add(center);
      target.applyMatrix4(basis).multiplyScalar(r).add(center);
      const c = rig.camera;
      // Blend in direction space so entry from a rear view never cuts through Saturn.
      const offset = c.position.clone().sub(center);
      const dest = eye.clone().sub(center);
      const dist = THREE.MathUtils.lerp(offset.length(),dest.length(),blend);
      rotation.setFromUnitVectors(offset.normalize(),dest.normalize());
      offset.applyQuaternion(new THREE.Quaternion().slerp(rotation,blend));
      c.position.copy(center).addScaledVector(offset,dist);
      const aim = center.clone().lerp(target,blend);
      look.lookAt(c.position,aim,c.up);
      c.quaternion.setFromRotationMatrix(look);
      c.updateMatrixWorld();
      bar.style.transform = 'scaleX('+(t/20)+')';
      return blend*(1-THREE.MathUtils.smoothstep(dist/r,2.65,4.2));
    },
    dispose(){
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('wheel',outside,true);
      document.removeEventListener('visibilitychange',suspend);
      host.removeEventListener('click',outside,true);
      styles.remove();
      strip.remove();
    },
  };
}
