import * as THREE from 'three';
import type { CameraRig } from '../scene/cameraRig';
import type { BodyNode } from '../planets/planet';
import './views.css';

const names = {
  en: ['Signature View','Ring Plane','Polar View','Backlit Eclipse','Ice Flyby','Golden Signature','Ring Canyon','Cloud Horizon'],
  my: ['မူလမြင်ကွင်း','ကွင်းဘေးမှ','ဝင်ရိုးစွန်း','နေကြတ်မြင်ကွင်း','ရေခဲကွင်းအနီး','ရွှေရောင်ကွင်း','ကွင်းကြား','တိမ်တိုက်'],
  ja: ['基本ビュー','リング側面','北極','逆光の食','氷の接近飛行','黄金の環','環の谷','雲の地平線'],
};
type Language = keyof typeof names;
export function createViews(node: BodyNode, rig: CameraRig) {
  const root = document.createElement('section');
  root.id = 'saturn-views';
  root.hidden = true;
  root.innerHTML = '<button type="button">‹</button><div aria-live="polite"><small></small><strong></strong></div><button type="button">›</button>';
  const [previous, next] = root.querySelectorAll('button');
  const label = root.querySelector('strong')!;
  const counter = root.querySelector('small')!;
  document.body.append(root);
  const pole = new THREE.Vector3(0,1,0).applyQuaternion(node.axis);
  const signature = new THREE.Vector3(-.96,.35,-.20).normalize();
  const plane = signature.clone().projectOnPlane(pole).normalize();
  const r = node.body.radius;
  let lang: Language = 'en';
  let index = 5;
  let active = false;
  function draw() {
    const controls = { en:['Previous view','Next view'], my:['အရင်မြင်ကွင်း','နောက်မြင်ကွင်း'], ja:['前の視点','次の視点'] }[lang];
    previous.setAttribute('aria-label',controls[0]);
    next.setAttribute('aria-label',controls[1]);
    label.textContent = names[lang][index];
    counter.textContent = 'SATURN   /   0' + (index + 1) + ' — 08';
    root.dataset.view = String(index);
  }
  function extent() {
    const width = rig.camera.aspect < 1;
    if(index===5) return r*(width?1.04:.94);
    return r * (index === 2 ? (width ? 1.52 : 1.61) : index === 1 ? (width ? 1.54 : 1.08)
      : index === 3 ? (width ? 1.52 : 1.21) : width ? 1.38 : 1.05);
  }
  function select(step:number) {
    if (!active) return;
    index = (index + step + 8) % 8;
    const dir = index === 0 || index === 5 ? signature : index === 6 ? plane.clone().addScaledVector(pole,.052) : index===7 ? plane.clone().addScaledVector(pole,.67) : index === 1 ? plane.clone().addScaledVector(pole,.065)
      : index === 2 ? pole : index === 3 ? node.mesh.getWorldPosition(new THREE.Vector3()).normalize()
      : plane.clone().addScaledVector(pole,.085);
    rig.setViewDirection(dir);
    rig.focus(r,extent(),false);
    // Keep the existing minimum camera clearance. Easing remains owned by the rig.
    if (index === 4 || index>5) rig.zoom(.001);
    if (rig.reducedMotion) rig.settleFraming();
    draw();
  }
  previous.onclick = () => select(-1);
  next.onclick = () => select(1);
  for (const type of ['pointerdown','pointerup','click','dblclick','touchstart']) root.addEventListener(type,e=>e.stopPropagation());
  return {
    get index(){return index;},
    golden(){ select(5-index); },
    update(focused:boolean, hidden:boolean, language:Language) {
      if (focused && (!active || lang !== language)) {
        if (!active) index = 5;
        lang = language;
        draw();
      }
      active = focused;
      const hide = !focused || hidden;
      if (root.hidden !== hide) root.hidden = hide;
      if (focused) rig.reframe(r,extent());
    },
    dispose(){ root.remove(); },
  };
}
