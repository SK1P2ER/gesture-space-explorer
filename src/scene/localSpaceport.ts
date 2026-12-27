import type { UltraSession } from '../performance/ultraSession';
import { loadCode } from '../net/loadCode';
import type {LocalSpaceportScene,GroundPose} from './localSpaceportScene';
import type {DesignModule} from './portDesign';
import type {ViewpointId} from './spaceport/types';
import type {Lang} from '../data/bodies';
import type {SpaceportVehicle} from '../sim/spaceportView';
import type {Insets} from './cameraRig';

const CANVAS_LABEL: Record<Lang, string> = {
  en: 'Tanegashima Spaceport · 3D ground view',
  my: 'Tanegashima အာကာသဆိပ်ကမ်း · 3D မြေပြင်မြင်ကွင်း',
  ja: '種子島宇宙港 · 3D地上ビュー',
};

/** One view lease, independent of the sole Mission simulation. */
export class LocalSpaceport {
  readonly host=document.createElement('div');
  requested=false;
  status:'idle'|'loading'|'ready'|'failed'='idle';
  resolutionScale=1;
  /** Set by ?flags=spaceport2126 or spaceport2127: fetches the redesign. Null (the default): the authored port, and nothing extra is loaded. */
  loadDesign:((signal:AbortSignal,onFile?:()=>void)=>Promise<DesignModule>)|null=null;
  /** Use less data lasts until Retry city or a new page. A network fallback belongs only to its scene. */
  private preferSimple=false;
  private fallback=false;
  get simple(){return this.preferSimple||this.fallback;}
  filesReady=0;
  selectSimple(simple:boolean){
    if(!this.loadDesign)return;
    this.release();
    this.preferSimple=simple;
    this.enter();
  }
  /** Elevation of the Sun over the port, degrees (the redesign's sky follows it). */
  sunElevation=40;
  private scene:LocalSpaceportScene|null=null;
  private loadingScene:LocalSpaceportScene|null=null;
  private controller:AbortController|null=null;
  private suppressed=false;
  private wasDocking=false;
  private low=true;
  private lang:Lang='ja';
  constructor(private readonly steer:(x:number,y:number)=>void){this.host.id='local-spaceport';this.host.hidden=true;document.body.append(this.host);}
  setLanguage(lang:Lang){
    if(this.lang===lang&&this.scene?.renderer.domElement.getAttribute('aria-label')===CANVAS_LABEL[lang])return;
    this.lang=lang;
    this.applyLabel(this.scene??this.loadingScene);
  }
  private applyLabel(target:LocalSpaceportScene|null){target?.renderer.domElement.setAttribute('aria-label',CANVAS_LABEL[this.lang]);}
  get active(){return this.requested&&this.status==='ready';}
  get canvas(){return this.active?this.scene?.renderer.domElement??null:null;}
  get camera(){return this.scene?.camera??null;}
  get renderer(){return this.active?this.scene?.renderer??null:null;}
  get vehicleObject(){return this.scene?.vehicleObject??null;}
  enter(){this.requested=true;this.suppressed=false;if(this.status==='failed')this.release();this.ensure();}
  /** Hides the port behind another screen, such as the destination picker; a download goes on for the way back. */
  map(){this.requested=false;this.suppressed=true;this.host.hidden=true;}
  /** The visitor chose to leave the port: what is still loading ends. */
  leave(){if(this.status==='loading')this.release();this.map();}
  reset(){this.scene?.reset();}
  get activeView():ViewpointId|null{return this.scene?.activeView??null;}
  goTo(id:ViewpointId,reduced:boolean){this.scene?.goTo(id,reduced);}
  /** The ground camera pose while this view is on screen (null otherwise), and the way back to it. */
  viewPose():GroundPose|null{return this.active?this.scene?.viewPose()??null:null;}
  restoreView(pose:GroundPose|null){if(pose&&this.active)this.scene?.restoreView(pose);}
  rotate(dx:number,dy:number){this.scene?.rotate(dx,dy);}
  zoom(factor:number){this.scene?.zoom(factor);}
  restore(view:'globe'|'spaceport'){if(view==='spaceport')this.enter();else this.map();}
  sync(available:boolean,docking:boolean,inbound:boolean,low:boolean){
    this.low=low;
    if(!available){this.requested=false;this.suppressed=false;}
    if(docking&&!this.wasDocking&&!this.suppressed)this.enter();
    this.wasDocking=docking;
    if(!available&&!inbound){this.release();this.host.hidden=true;return;}
    if(inbound||this.requested)this.ensure();
    this.host.hidden=!this.active;
  }
  private ensure(){
    if(this.status!=='idle')return;
    const controller=this.controller=new AbortController();this.status='loading';
    const loadDesign=this.simple?null:this.loadDesign;
    const limit=()=>setTimeout(()=>{if(this.controller===controller){controller.abort();this.loadingScene?.dispose();this.loadingScene=null;this.status='failed';}},loadDesign?45000:20000);
    let deadline=limit();
    // A redesign that cannot be fetched must not cost the visitor the port: the authored one opens instead.
    const design=loadDesign?.(controller.signal,()=>{
      if(!controller.signal.aborted&&controller===this.controller)this.filesReady++;
    }).catch(error=>{
      if(!controller.signal.aborted&&controller===this.controller){
        this.fallback=true;
        console.warn('The redesigned port is unavailable; opening the authored port',error);
      }
      return null;
    })??null;
    void Promise.all([loadCode(()=>import('./localSpaceportScene')),design]).then(async([{LocalSpaceportScene},designModule])=>{
      if(controller.signal.aborted)return;
      // However long the design took, what opens now gets its full time.
      clearTimeout(deadline);deadline=limit();
      const scene=this.loadingScene=new LocalSpaceportScene(this.host,this.low,this.steer,designModule);
      this.applyLabel(scene);
      try {
        await scene.load(controller.signal);
        if(controller.signal.aborted||this.controller!==controller){scene.dispose();return;}
        this.loadingScene=null;this.scene=scene;this.status='ready';this.host.hidden=!this.active;
      }catch(error){scene.dispose();throw error;}
    }).catch(error=>{if(this.controller!==controller)return;this.loadingScene=null;this.status='failed';console.warn('Ground spaceport unavailable; Earth map remains usable',error);}).finally(()=>clearTimeout(deadline));
  }
  redrawPhoto(){this.scene?.redrawPhoto();}
  render(state:SpaceportVehicle,dt:number,low:boolean,night:number,insets:Readonly<Insets>,reduced:boolean,scale=1,present=true,ultra?:UltraSession){this.resolutionScale=Math.max(.6,scale);if(this.active)this.scene?.render(state,dt,low,night,insets,reduced,this.resolutionScale,this.sunElevation,present,ultra);}
  private release(){this.controller?.abort();this.controller=null;this.loadingScene?.dispose();this.loadingScene=null;this.scene?.dispose();this.scene=null;this.status='idle';this.fallback=false;this.filesReady=0;}
  dispose(){this.release();this.host.remove();}
}
