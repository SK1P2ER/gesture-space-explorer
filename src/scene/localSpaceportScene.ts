import { currentDevice, isMobile } from '../quality';
import { GroundContext } from './localSpaceportContext';
import type { UltraSession } from '../performance/ultraSession';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {loadAsset} from '../net/assetQueue';
import {fetchDecoder} from '../net/decoder';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {rememberMeshes} from './authoredMeshes';
import {Rocket} from './rocketKit';
import {SpaceportCollision,type SpaceportSite} from './spaceportCollision';
import {isRegionalSurface} from './japanSiteStyle';
import {P24_CAMERAS, P24_REVIEW_ARRIVAL_TIME, addP24PracticalLights, applyP24ArrivalReview,P24_EXPOSURE,P24_SKY,P24_SUN_COLOR,P24_SUN_DIRECTION,p24CameraPose,p24VerticalFov} from './p24BlenderLook';
import {enhanceCoastalWater,type CoastalWaterController} from './coastalWater';
import {applyLegacyArrivalVisibility, fetchSpceLineVehicle, loadSpceLineVehicle, type SpceLineVehicle} from './spceLineVehicle';
import {spaceportPose,type SpaceportVehicle} from '../sim/spaceportView';
import type {Insets} from './cameraRig';
import {atmosphereOf} from '../data/atmosphere';
import type {CameraDirector,ViewpointId} from './spaceport';
import type {DesignModule,PortDesign} from './portDesign';

const ROOT=`${import.meta.env.BASE_URL}spaceport/`;
/** Metre-coordinate gameplay scene. It never owns a timer, trip, docking attempt or RAF. */
export interface GroundPose { eye: [number, number, number]; target: [number, number, number]; /** The redesign's viewpoint this pose belongs to. */ view?: ViewpointId }

export class LocalSpaceportScene {
  readonly scene=new THREE.Scene();
  readonly camera=new THREE.PerspectiveCamera(40,1,.4,18000);
  readonly renderer:THREE.WebGLRenderer;
  private readonly groundContext: GroundContext;
  private readonly controls:OrbitControls;
  private readonly sun=new THREE.DirectionalLight(0xfff1dc,3);
  private readonly ambient=new THREE.HemisphereLight(0xdfe9ff,0x777a76,1.2);
  private readonly draco=new DRACOLoader().setWorkerLimit(1);
  private model:THREE.Group|null=null;
  private spceLine:SpceLineVehicle|null=null;
  private authoredStack:THREE.Object3D|null=null;
  private mixer:THREE.AnimationMixer|null=null;
  private collision:SpaceportCollision|null=null;
  private vehicle:Rocket;
  private pendingVehicle:Rocket|null=null;
  private low:boolean;
  private docking=false;
  private disposed=false;
  private refitAfterRestore = false;
  private width=0;private height=0;private ratio=0;
  private resolutionScale=1;
  private readonly previousEye=new THREE.Vector3();
  private readonly resize:ResizeObserver;
  private readonly stars:THREE.Points;
  private water:CoastalWaterController|null=null;
  private waterTime=0;
  private design:PortDesign|null=null;
  private director:CameraDirector|null=null;
  private prep=0;
  private baseSite:SpaceportSite|null=null;
  private shadowKey='';
  /** Puts the authored model back as loaded: a design may hide or trim it, and is rebuilt for another quality. */
  private restoreAuthored:(()=>void)|null=null;
  constructor(private readonly host:HTMLElement,low:boolean,private readonly steer:(x:number,y:number)=>void,private designModule:DesignModule|null=null) {
    this.low=low;
    this.renderer=new THREE.WebGLRenderer({
      antialias:true,logarithmicDepthBuffer:true,
      powerPreference:isMobile(currentDevice())?'default':'high-performance',
    });
    this.groundContext = new GroundContext(this.renderer.domElement, () => {
      // Refit on the next visible frame, without resetting the director or orbit pose.
      this.refitAfterRestore = true;
      this.shadowKey = '';
      this.renderer.shadowMap.needsUpdate = true;
    });
    this.renderer.domElement.id='spaceport-ground-canvas';this.renderer.domElement.tabIndex=0;
    this.renderer.domElement.dataset.sceneShortcuts='scene';
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.AgXToneMapping;
    this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.sun.shadow.mapSize.set(1024,1024);this.sun.shadow.normalBias=.4;this.sun.shadow.bias=-.0005;
    Object.assign(this.sun.shadow.camera,{left:-600,right:600,top:600,bottom:-600,near:1,far:2000});
    host.append(this.renderer.domElement);
    this.scene.add(this.sun,this.ambient);this.sun.position.set(...P24_SUN_DIRECTION).multiplyScalar(800);this.sun.color.setRGB(...P24_SUN_COLOR);
    addP24PracticalLights(this.scene);
    this.controls=new OrbitControls(this.camera,this.renderer.domElement);
    this.controls.minDistance=35;this.controls.maxDistance=1400;this.controls.maxPolarAngle=Math.PI*.48;
    this.controls.enableDamping=true;
    this.controls.addEventListener('start',this.takeCamera);
    if(designModule)this.director=new designModule.CameraDirector();
    this.vehicle=this.makeVehicle(low);this.scene.add(this.vehicle.group);
    const points=new Float32Array(600*3);
    for(let i=0;i<600;i++){const a=i*2.399963,b=(i+.5)/600,y=.1+.9*b,r=Math.sqrt(1-y*y);points.set([6500*r*Math.cos(a),6500*y,6500*r*Math.sin(a)],i*3);}
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(points,3));
    this.stars=new THREE.Points(geometry,new THREE.PointsMaterial({color:0xd4e2ef,size:5,depthWrite:false}));this.scene.add(this.stars);
    this.renderer.domElement.addEventListener('pointermove',this.onPointer);
    this.resize=new ResizeObserver(()=>this.fit());this.resize.observe(host);this.fit();this.reset();
  }
  private makeVehicle(low:boolean){return new Rocket({design:'shuttle',engines:5,quality:low?'low':'high',textureSize:low?64:512});}
  async load(signal:AbortSignal) {
    try {
      let [asset,metadata,vehicleData,decoder]=await Promise.all([loadAsset(`${ROOT}tanegashima-m03.glb`,{signal,priority:1}),loadAsset(`${ROOT}site.json`,{signal,priority:1}),this.designModule?null:fetchSpceLineVehicle(ROOT,signal),fetchDecoder(signal)]);
      this.draco.setDecoderPath(decoder);
      const site=JSON.parse(new TextDecoder().decode(metadata.data)) as SpaceportSite;
      const gltf=await new GLTFLoader().setDRACOLoader(this.draco).parseAsync(asset.data,ROOT);
      this.model=gltf.scene;
      if(signal.aborted||this.disposed){this.disposeModel();return;}
      this.collision=new SpaceportCollision(site);
      this.mixer=new THREE.AnimationMixer(gltf.scene);
      const actions=gltf.animations.map(clip=>this.mixer!.clipAction(clip).play());
      this.mixer.setTime(0);
      for(const action of actions)action.paused=true;
      applyP24ArrivalReview(this.mixer,actions);
      gltf.scene.traverse(object=>{
        if (object.name === 'CTRL_|_Shuttle_ascent' || object.userData.name === 'CTRL | Shuttle ascent') {
          this.authoredStack = object;
        }
        if (/^FX[_ |]/.test(object.name)) object.visible=false;
        if(!(object instanceof THREE.Mesh))return;
        const sourceMaterials=Array.isArray(object.material)?object.material:[object.material];
        object.castShadow=!sourceMaterials.some(material=>isRegionalSurface(material.name)||/asphalt|road.paint|pavers/i.test(material.name));object.receiveShadow=true;
        for(const material of sourceMaterials)if(material.name==='Web open ocean')this.water??=enhanceCoastalWater(material,this.sun.position);
      });
      this.scene.add(gltf.scene);
      if (this.designModule) {
        this.restoreAuthored = rememberMeshes(gltf.scene);
        this.installDesign(site);
      }
      // Without a design to load (or when it failed), the authored port shows its own curbside vehicle.
      if (!vehicleData && !this.design) vehicleData = await fetchSpceLineVehicle(ROOT, signal);
      this.spceLine = vehicleData && await loadSpceLineVehicle(ROOT, this.draco, signal, vehicleData);
      if (this.spceLine && !signal.aborted && !this.disposed) {
        applyLegacyArrivalVisibility(gltf.scene, this.spceLine);
        this.spceLine.setTime(P24_REVIEW_ARRIVAL_TIME);
        this.scene.add(this.spceLine.root);
      }
      await this.vehicle.ready;
      if (this.design && this.designModule?.wholePort && !signal.aborted && !this.disposed) {
        // A whole city's shaders take seconds: build them beside the page, lit as the first frame will be.
        this.renderer.shadowMap.enabled = this.sun.castShadow = !this.low;
        this.vehicle.setShadows(!this.low);
        if (this.authoredStack) this.vehicle.group.visible = false; // its engine light would make them other shaders
        this.design.update({ dt: 0, time: 0, low: this.low, reduced: true, night: 0, sunElevation: 40, prep: 0, camera: this.camera });
        if (this.groundContext.ready) await this.renderer.compileAsync(this.scene, this.camera);
      }
    } finally {this.draco.dispose();if(signal.aborted||this.disposed)this.dispose();}
  }
  private ultra?: UltraSession;
  redrawPhoto(){if(this.groundContext.ready)this.renderer.render(this.scene,this.camera);}
  private fit(){
    if(!this.groundContext.ready)return;
    const {width,height}=this.host.getBoundingClientRect();
    const normal=Math.min(devicePixelRatio,this.low?1:1.5)*this.resolutionScale;
    const ratio=this.ultra?.ratio(this.renderer,width,height)??normal;
    if (!width || !height) {
      // A hidden ground view can remain mounted behind the solar view.
      if (this.ultra && this.width && this.height) {
        this.renderer.setDrawingBufferSize(1, 1, 1);
        this.width = this.height = 0;
      }
      return;
    }
    const resized = width !== this.width || height !== this.height;
    const restoring = this.refitAfterRestore;
    if (!restoring && !resized && ratio === this.ratio) return;
    this.refitAfterRestore = false;
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    if (this.ultra) this.ratio = this.ultra.apply(this.renderer, width, height, normal);
    else {
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
    }
    // A live tier change must not restart the viewpoint director.
    if (resized || (!restoring && !this.ultra)) {
      this.camera.aspect = width / height;
      this.camera.fov = p24VerticalFov(P24_CAMERAS.overview, this.camera.aspect);
      this.camera.updateProjectionMatrix();
      this.reframe();
    }
  }
  /** A viewpoint is framed for the shape of the screen: take it again when the first real size, a rotation or a resize arrives. */
  private reframe(){const view=this.director?.active;if(view)this.goTo(view,!this.director!.moving);}
  /** The ground camera's pose (eye and orbit target, which also fix the zoom), so a view that covers it can hand it back. */
  viewPose():GroundPose{return {eye:this.camera.position.toArray() as GroundPose['eye'],target:this.controls.target.toArray() as GroundPose['target'],...(this.activeView&&{view:this.activeView})};}
  /** Back to a saved pose. Any leftover drag momentum (damping) is spent first, so the camera doesn't drift off it. */
  restoreView(pose:GroundPose){if(this.docking)return;this.takeCamera();const damping=this.controls.enableDamping;this.controls.enableDamping=false;this.controls.update();this.camera.position.fromArray(pose.eye);this.controls.target.fromArray(pose.target);this.controls.update();this.controls.enableDamping=damping;if(pose.view)this.goTo(pose.view,true);}
  private readonly takeCamera=()=>{this.director?.cancel();};
  /** The viewpoint on screen or being approached; null without the redesign or once the visitor has moved. */
  get activeView():ViewpointId|null{return this.director?.active??null;}
  goTo(id:ViewpointId,reduced:boolean){if(!this.director||this.docking)return;const damping=this.controls.enableDamping;this.controls.enableDamping=false;this.controls.update();this.controls.enableDamping=damping;this.director.goTo(id,this.camera,this.controls.target,reduced);}
  reset(){
    if(this.director){this.goTo('coast',true);this.controls.update();return;}
    const eye=new THREE.Vector3(),target=new THREE.Vector3();
    p24CameraPose(P24_CAMERAS.overview,eye,target);
    this.restoreView({eye:eye.toArray(),target:target.toArray()});

  }
  rotate(dx:number,dy:number){if(this.docking)return;this.takeCamera();const offset=this.camera.position.clone().sub(this.controls.target),s=new THREE.Spherical().setFromVector3(offset);s.theta+=dx;s.phi=THREE.MathUtils.clamp(s.phi+dy,.15,Math.PI*.48);this.camera.position.copy(this.controls.target).add(new THREE.Vector3().setFromSpherical(s));this.controls.update();}
  zoom(factor:number){if(this.docking)return;this.takeCamera();const offset=this.camera.position.clone().sub(this.controls.target);offset.setLength(THREE.MathUtils.clamp(offset.length()*factor,35,1400));this.camera.position.copy(this.controls.target).add(offset);this.controls.update();}
  private readonly onPointer=(event:PointerEvent)=>{if(this.docking&&(event.pointerType==='mouse'||event.buttons)){const rect=this.renderer.domElement.getBoundingClientRect();this.steer((event.clientX-rect.left)/rect.width*2-1,(event.clientY-rect.top)/rect.height*2-1);}};
  private installDesign(site:SpaceportSite){
    if(!this.designModule||!this.model)return;
    const rebuilt=this.design!==null;
    this.design?.dispose();this.design=null;this.restoreAuthored?.();
    try{
      this.design=new this.designModule.SpaceportDesign({scene:this.scene,model:this.model,site,low:this.low,host:'ground',renderer:this.renderer});
    }catch(error){
      // The visitor keeps a working port: the authored one, with its own camera.
      console.warn('The redesigned port could not be built; showing the authored port',error);
      this.restoreAuthored?.();this.designModule=null;this.director=null;this.baseSite=null;
      this.collision=new SpaceportCollision(site);this.renderer.shadowMap.autoUpdate=true;this.reset();
      return;
    }
    // The curbside arrival (its passengers and pod) stays in the Launch Preview; from the air it is only triangles.
    this.model.traverse(object=>{if(object instanceof THREE.Mesh&&object.name.includes('Arrival'))object.visible=false;});
    this.collision=new SpaceportCollision(this.design.site);
    this.renderer.shadowMap.autoUpdate=false;
    this.baseSite=site;this.shadowKey='';
    if(!rebuilt)this.reset();
  }
  private setQuality(low:boolean){
    if(this.low===low)return;this.low=low;if(this.baseSite)this.installDesign(this.baseSite);this.pendingVehicle?.dispose();
    const next=this.pendingVehicle=this.makeVehicle(low);
    void next.ready.then(()=>{if(this.disposed||this.pendingVehicle!==next){next.dispose();return;}this.pendingVehicle=null;this.vehicle.dispose();this.vehicle=next;this.scene.add(next.group);});
  }
  render(state:SpaceportVehicle,dt:number,low:boolean,night:number,insets:Readonly<Insets>,reduced:boolean,resolutionScale=1,sunElevation=40,present=true,ultra?:UltraSession) {
    this.ultra=ultra;
    if(!this.groundContext.ready||!this.collision)return;
    this.resolutionScale=Math.max(.6,resolutionScale);
    this.setQuality(low);this.fit();this.renderer.shadowMap.enabled=!low;this.sun.castShadow=!low;this.vehicle.setShadows(!low);
    const landing=this.collision.site.landing,pose=spaceportPose(state,landing);
    if(!state.stacked)this.vehicle.separate(true);else this.vehicle.restack();
    this.vehicle.setLander(!state.stacked);
    const usingAuthoredStack = this.authoredStack !== null && state.stacked && state.phase === 'baseView';
    if (this.authoredStack) this.authoredStack.visible = usingAuthoredStack;
    this.vehicle.group.visible = !usingAuthoredStack;
    this.vehicle.group.scale.setScalar(landing.radius/.35*.5);
    this.vehicle.setNight(night,false);
    this.vehicle.group.position.set(pose.x,pose.y,pose.z);this.vehicle.setThrust(pose.thrust,state.docking?.t??0,atmosphereOf('earth'),reduced);this.vehicle.update(dt);
    this.previousEye.copy(this.camera.position);
    const wasDocking=this.docking;this.docking=state.phase==='docking';this.controls.enabled=!this.docking;
    if(this.docking)this.director?.cancel();
    const directed=!this.docking&&this.director?.update(dt,this.camera,this.controls.target);
    if(this.docking){const height=(state.docking?.alt??0)*landing.radius,look=new THREE.Vector3(landing.center[0],landing.center[1]+height*.62+12,landing.center[2]);const [sx,sz]=this.designModule?.landingSide??[-.6,.8];this.camera.position.copy(look).add(new THREE.Vector3(sx*(180+height*.5),95+height*.45,sz*(180+height*.5)));this.controls.target.copy(look);}
    else if(wasDocking)this.controls.target.set(pose.x,pose.y+15,pose.z);
    this.controls.enableDamping=!reduced;this.controls.update();
    // A scripted move clears buildings on its own path; only the visitor's motion is swept against walls.
    if(directed)this.camera.position.y=Math.max(this.camera.position.y,this.collision.floorAt(this.camera.position.x,this.camera.position.z));
    else this.camera.position.copy(this.collision.constrain(this.previousEye,this.camera.position));
    const sky=P24_SKY.clone().lerp(new THREE.Color(0x101c2d),night);
    this.scene.background=sky;this.scene.fog=new THREE.Fog(sky,2500,9000);
    this.sun.intensity=3*(1-night)+.08;this.ambient.intensity=1.2-night*.55;this.stars.visible=night>.5;
    this.waterTime+=dt;this.water?.update(this.waterTime,reduced);this.water?.setLighting(night>.5?'night':this.design&&sunElevation<9?'sunset':'day',0,this.sun.position);
    this.renderer.toneMappingExposure=P24_EXPOSURE+night*.15;
    if(this.design){
      // The bridge clears the vehicle while the mission is in its launch phase and returns when the launch is called off.
      this.prep=reduced?Number(state.phase==='launch'):THREE.MathUtils.clamp(this.prep+(state.phase==='launch'?dt:-dt)/3,0,1);
      this.design.update({dt,time:reduced?0:this.waterTime,low,reduced,night,sunElevation,prep:this.prep,camera:this.camera});
      // The Sun and the port stand still: redraw the shadow map only when something that casts one has moved.
      const key=`${low}|${sunElevation.toFixed(0)}|${state.phase}|${state.stacked}|${this.prep.toFixed(2)}`;
      if(this.docking||key!==this.shadowKey)this.renderer.shadowMap.needsUpdate=true;
      this.shadowKey=key;
    }
    const {width,height}=this.host.getBoundingClientRect();
    if (!width || !height) return;
    // Widen the source lens before shifting it into the unobscured part of Ground View.
    const panelWidth = insets.left + insets.right;
    const frameWidth = this.docking || panelWidth === 0 ? 1 : Math.max(.42, (1 - panelWidth) * .9);
    const frameHeight = this.docking ? 1 : Math.max(.48, 1 - insets.top - insets.bottom);
    this.camera.fov = p24VerticalFov(P24_CAMERAS.overview, width / height, frameHeight, frameWidth);
    this.camera.setViewOffset(width,height,(insets.right-insets.left)*width/2,(insets.bottom-insets.top)*height/2,width,height);
    this.camera.updateMatrixWorld();this.spceLine?.updateLod(this.camera);
    if(present)this.renderer.render(this.scene,this.camera);
  }
  get vehicleObject(){return this.vehicle.group;}
  private disposeModel(){
    this.design?.dispose();this.design=null;
    this.spceLine?.dispose();this.spceLine=null;
    this.mixer?.stopAllAction();if(this.model)this.mixer?.uncacheRoot(this.model);
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
    this.model?.traverse(node=>{if(node instanceof THREE.Mesh){geometries.add(node.geometry);for(const material of Array.isArray(node.material)?node.material:[node.material])materials.add(material);}});
    for(const geometry of geometries)geometry.dispose();for(const material of materials){for(const value of Object.values(material))if(value instanceof THREE.Texture)textures.add(value);material.dispose();}
    for(const texture of textures){texture.dispose();if(typeof ImageBitmap!=='undefined'&&texture.image instanceof ImageBitmap)texture.image.close();}
    this.model=null;this.authoredStack=null;this.restoreAuthored=null;
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;this.groundContext.dispose();this.resize.disconnect();this.controls.removeEventListener('start',this.takeCamera);this.controls.dispose();this.renderer.domElement.removeEventListener('pointermove',this.onPointer);
    this.vehicle.dispose();this.pendingVehicle?.dispose();this.disposeModel();
    this.stars.geometry.dispose();(this.stars.material as THREE.Material).dispose();this.renderer.dispose();this.renderer.forceContextLoss();this.renderer.domElement.remove();
  }
}
