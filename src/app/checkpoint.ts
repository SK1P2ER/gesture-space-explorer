import {BASES} from '../data/bases';
import {isOuterStation} from '../data/baseLayouts/outerStations';
import {MIN_TIME,MAX_TIME} from '../sim/clock';
import type {DockingState} from '../sim/docking';
import type {Lang} from '../data/bodies';
import {parseJezeroTrip,type JezeroTrip} from './jezeroTrip';
import { isLandmarkId, type LandmarkId } from './jezeroLandmarks';
import { parseLunarTrip, type LunarTrip } from './lunarTrip';
import { isMoonObservationId, type MoonObservationId } from './moonObservations';

export const CHECKPOINT_KEY='gse.mission.v1';
export interface MissionCheckpoint {
  version:1;savedAt:number;time:number;lang:Lang;baseId:string;destinationId:string|null;stacked:boolean;fuel:number;
  phase:'base'|'travel'|'docking';
  view?:'globe'|'spaceport';
  jezeroTrip?:JezeroTrip;
  /** A landmark or the wide view when exploring Jezero. Older checkpoints omit it. */
  lastLandmarkId?: LandmarkId | null;
  outpostExplore?:boolean;
  lunarTrip?: LunarTrip;
  lunarExplore?: true;
  moonObservation?: MoonObservationId;
  guidedLunarDeparture?: true;
  trip?:{fromId:string;toId:string;elapsed:number;seconds:number;km:number;fuel:number;lander:boolean};
  dock?:{state:DockingState;auto:boolean;misses:number;settle:number;legT:number;fromId?:string};
}
const finite=(n:unknown,min:number,max:number):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const validBase=(id:unknown):id is string=>typeof id==='string'&&BASES.some(b=>b.id===id);
/** Invalid/old snapshots are discarded without affecting startup or existing settings. */
export function parseCheckpoint(raw:string|null):MissionCheckpoint|null {
  if(!raw||raw.length>4096)return null;
  try {
    const s=JSON.parse(raw) as MissionCheckpoint;
    if(s.view!==undefined&&s.view!=='globe'&&s.view!=='spaceport')return null;
    if(s.version!==1||!validBase(s.baseId)||!(s.destinationId===null||validBase(s.destinationId))||s.destinationId===s.baseId||typeof s.stacked!=='boolean'||!finite(s.fuel,0,1)||!['en','my','ja'].includes(s.lang)||!finite(s.time,MIN_TIME,MAX_TIME)||!finite(s.savedAt,0,Date.now()+60000))return null;
    if(s.jezeroTrip!==undefined) {
      const trip=parseJezeroTrip(s.jezeroTrip);
      if(trip)s.jezeroTrip=trip;else delete s.jezeroTrip;
    }
    if(s.outpostExplore!==undefined&&(typeof s.outpostExplore!=='boolean'||s.phase!=='base'||!isOuterStation(s.baseId)))return null;
    if(s.phase==='travel') {
      const t=s.trip;
      if(!t||!validBase(t.fromId)||!validBase(t.toId)||t.fromId===t.toId||s.baseId!==t.fromId||s.destinationId!==t.toId||!finite(t.seconds,1,600)||!finite(t.elapsed,0,t.seconds)||!finite(t.km,0,1e12)||!finite(t.fuel,0,1)||typeof t.lander!=='boolean')return null;
    }else if(s.phase==='docking') {
      const d=s.dock,p=d?.state;
      if(!d||!p||!finite(p.x,-100,100)||!finite(p.z,-100,100)||!finite(p.alt,0,10)||!finite(p.vx,-10,10)||!finite(p.vz,-10,10)||!finite(p.t,0,600)||![null,'landed','missed'].includes(p.outcome)||typeof d.auto!=='boolean'||!finite(d.misses,0,10000)||!finite(d.settle,0,.81)||!finite(d.legT,0,600))return null;
      if((p.outcome!==null)!==(p.alt===0))return null;
      if(d.fromId!==undefined&&(!validBase(d.fromId)||d.fromId===s.baseId))delete d.fromId;
    }else if(s.phase!=='base')return null;
    if (s.lastLandmarkId !== undefined) {
      if (s.phase !== 'base' || s.baseId !== 'jezero' || s.view === 'spaceport') delete s.lastLandmarkId;
      else if (!isLandmarkId(s.lastLandmarkId)) s.lastLandmarkId = null;
    }
    if (s.guidedLunarDeparture !== true || s.phase !== 'base' || s.baseId !== 'cape' || s.destinationId !== 'tranquility') delete s.guidedLunarDeparture;
    if (s.lunarExplore !== true || s.phase !== 'base' || s.baseId !== 'tranquility' || s.view === 'spaceport') delete s.lunarExplore;
    if (!s.lunarExplore || !isMoonObservationId(s.moonObservation)) delete s.moonObservation;
    if (s.lunarTrip !== undefined) {
      const from = s.phase === 'travel' ? s.trip?.fromId : s.dock?.fromId;
      const to = s.phase === 'travel' ? s.trip?.toId : s.baseId;
      const validLeg = (from === 'cape' && to === 'tranquility') || (from === 'tranquility' && to === 'cape');
      const trip = (s.phase === 'base' ? s.baseId === 'tranquility' : validLeg) ? parseLunarTrip(s.lunarTrip) : null;
      if (trip) s.lunarTrip = trip;
      else delete s.lunarTrip;
    }
    return s;
  }catch{return null;}
}
export function readCheckpoint(storage:Pick<Storage,'getItem'>|null) {try{return parseCheckpoint(storage?.getItem(CHECKPOINT_KEY)??null);}catch{return null;}}
export function writeCheckpoint(storage:Pick<Storage,'setItem'|'removeItem'>|null,value:MissionCheckpoint|null) {
  try{if(value)storage?.setItem(CHECKPOINT_KEY,JSON.stringify(value));else storage?.removeItem(CHECKPOINT_KEY);}catch{/* Storage is optional. */}
}
