import type {LocalSpaceport} from '../scene/localSpaceport';
import * as THREE from 'three';
import type {Lang} from '../data/bodies';
import {entersZone,type ClearZone} from './activeVehicle';
type CityChoice=Pick<LocalSpaceport,'simple'|'filesReady'|'selectSimple'>;
const TEXT={
 simple:{en:'Use less data',my:'ဒေတာချွေတာရန်',ja:'通信量を抑える'},
 retryCity:{en:'Retry city',my:'မြို့ကို ပြန်ဖွင့်ရန်',ja:'都市を再読み込み'},
 simpleView:{en:'Simple spaceport',my:'ရိုးရှင်းသော အာကာသစခန်း',ja:'簡易版の宇宙港'},
 files:{en:'Files loaded',my:'ရယူပြီးသော ဖိုင်',ja:'読込済みファイル'},
 enter:{en:'Enter spaceport',my:'စခန်းထဲ ဝင်ရန်',ja:'宇宙港に入る'},
 map:{en:'Earth map',my:'ကမ္ဘာ့မြေပုံ',ja:'地球マップ'},
 reset:{en:'Reset view',my:'မြင်ကွင်း ပြန်ချိန်ရန်',ja:'視点をリセット'},
 marker:{en:'Tanegashima · Enter',my:'တနီဂါရှီမာ · ဝင်ရန်',ja:'種子島 · 入場'},
 ground:{en:'Japan spaceport · Ground view',my:'ဂျပန်စခန်း · မြေပြင်မြင်ကွင်း',ja:'日本の宇宙港 · 地上ビュー'},
 globe:{en:'Earth map · Japan',my:'ကမ္ဘာ့မြေပုံ · ဂျပန်',ja:'地球マップ · 日本'},
 loading:{en:'Opening spaceport…',my:'စခန်း ဖွင့်နေပါသည်…',ja:'宇宙港を読み込み中…'},
 failed:{en:'Ground view unavailable · retry Enter spaceport',my:'မြေပြင်မြင်ကွင်း ဖွင့်မရပါ · ပြန်ဝင်ကြည့်ပါ',ja:'地上ビューを読み込めません・もう一度入場してください'},
};
export class JapanViewControls {
 readonly root=document.createElement('div');
 readonly notice=document.createElement('div');
 private offerSimple=false;
 private readonly enter=document.createElement('button');private readonly map=document.createElement('button');private readonly reset=document.createElement('button');
 private readonly caption=document.createElement('p');private readonly marker=document.createElement('button');private readonly floating=document.createElement('div');private readonly toggle=document.createElement('button');
 private readonly dataMode=document.createElement('button');
 private city?:CityChoice;
 private readonly point=new THREE.Vector3();private requested=false;
 // Rotation and localized text move the controls. Cache their bounds outside the frame loop.
 private readonly controls = ['#camera-off', '#hand-control', '#menu', '#preview']
   .map(selector => document.querySelector<HTMLElement>(selector)).filter(el => el !== null);
 private zones: ClearZone[] = [];
 private markerSize?: { width: number; height: number };
 private readonly measure = () => {
  this.markerSize = undefined;
  this.zones = [...this.controls, this.notice].map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
 };
 private readonly observer = new ResizeObserver(this.measure);
 constructor(enter:()=>void,map:()=>void,reset:()=>void){
  this.root.className='japan-view-controls';this.caption.className='spaceport-view-caption';this.caption.setAttribute('role','status');
  this.enter.id='enter-spaceport';this.map.id='earth-map';this.reset.id='reset-spaceport';this.marker.id='japan-site-marker';this.marker.className='japan-site-marker';this.marker.hidden=true;
  this.floating.className='spaceport-navigation';this.floating.hidden=true;this.toggle.id='spaceport-view-toggle';
  for(const [button,handler]of [[this.enter,enter],[this.marker,enter],[this.map,map],[this.reset,reset],[this.toggle,()=>this.requested?map():enter()]] as const){button.type='button';button.classList.add('chip');button.addEventListener('click',()=>{handler();button.blur();});}
  this.dataMode.type='button';this.dataMode.className='chip';this.dataMode.id='spaceport-data-mode';this.dataMode.hidden=true;
  this.notice.className='spaceport-download';this.notice.hidden=true;
  this.dataMode.addEventListener('click',()=>this.city?.selectSimple(this.offerSimple));
  this.root.append(this.caption,this.enter,this.dataMode,this.map,this.reset);this.floating.append(this.toggle);document.body.append(this.marker,this.floating);
  for (const el of [...this.controls, this.notice]) this.observer.observe(el);
  window.addEventListener('resize', this.measure);
 }
 render(lang:Lang,active:boolean,requested:boolean,status:string,docking:boolean,city?:CityChoice){
  this.requested=requested;
  this.enter.textContent=TEXT[status==='loading'&&requested?'loading':'enter'][lang];this.enter.disabled=requested&&status==='loading';this.enter.hidden=active;
  this.map.textContent=TEXT.map[lang];this.map.hidden=!requested;this.reset.textContent=TEXT.reset[lang];
  this.city=city;
  const simple=!!city?.simple;
  const loading=requested&&status==='loading';
  // A finished city has no ongoing download to cancel. Switching is for the
  // globe, the loading state and the smaller fallback in Terminal Details.
  this.dataMode.hidden=!city||docking||(active&&!simple)||(loading&&simple);
  this.offerSimple=!simple;
  // Keep loading and recovery above the tabs, even on a folded sheet. Move the
  // same controls only on transitions, so file updates never steal focus or scroll.
  const showNotice=!!city&&requested&&!docking&&(loading||status==='failed');
  if(this.notice.hidden===showNotice){
   this.notice.hidden=!showNotice;
   if(showNotice){
    this.notice.append(this.caption,this.dataMode);
    if(this.notice.parentElement)this.notice.parentElement.scrollTop=0;
   }else{
    this.root.prepend(this.caption);
    this.enter.after(this.dataMode);
   }
  }
  const label=TEXT[simple?'retryCity':'simple'][lang];
  if(this.dataMode.textContent!==label)this.dataMode.textContent=label;
  const title=TEXT[requested&&status==='failed'?'failed':loading?'loading':active?(simple?'simpleView':'ground'):'globe'][lang];
  const caption=loading&&!simple&&city?.filesReady ? `${title} · ${TEXT.files[lang]} ${city.filesReady}` : title;
  if(this.caption.textContent!==caption)this.caption.textContent=caption;
  if (this.marker.textContent !== TEXT.marker[lang]) {
   this.marker.textContent = TEXT.marker[lang];
   this.markerSize = undefined;
  }
  this.floating.hidden=!docking;this.toggle.textContent=TEXT[requested?'map':'enter'][lang];
 }
 /** The marker yields to the picker entry, the camera and footer controls and a pending download. */
 update(base:THREE.Object3D,camera:THREE.Camera,visible:boolean,keepClear:ClearZone|null=null){
  const world=base.getWorldPosition(new THREE.Vector3());
  this.point.copy(world).project(camera);
  const forward=world.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()))>0;
  const front=!base.parent||world.clone().sub(base.parent.getWorldPosition(new THREE.Vector3())).dot(camera.position.clone().sub(world))>0;
  this.marker.hidden=!visible||!forward||!front||this.point.z< -1||this.point.z>1||Math.abs(this.point.x)>1||Math.abs(this.point.y)>1;
  if (!this.marker.hidden) {
   const x = (this.point.x + 1) * innerWidth / 2, y = (1 - this.point.y) * innerHeight / 2;
   this.marker.style.left = `${x}px`;
   this.marker.style.top = `${y}px`;
   // CSS centers the marker on its projected point. Avoid forcing layout on every frame.
   const { width, height } = this.markerSize ??= this.marker.getBoundingClientRect();
   const rect = { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 };
   if ((keepClear && entersZone(rect, keepClear)) || this.zones.some(zone => entersZone(rect, zone, 0))) this.marker.hidden = true;
  }
 }
 dispose(){this.observer.disconnect();window.removeEventListener('resize', this.measure);this.marker.remove();this.root.remove();this.notice.remove();this.floating.remove();}
}
