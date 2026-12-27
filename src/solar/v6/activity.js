import * as T from 'three'
export function createActivity(tier){
 const [n,count]=({ultra:[512,36],high:[256,18],lite:[128,8]})[tier]
 const pixels=new Uint8Array(n*n*4)
 const map=new T.DataTexture(pixels,n,n,T.RGBAFormat)
 map.wrapS=T.RepeatWrapping;map.magFilter=map.minFilter=T.LinearFilter
 const regions=[]
 const spots=[
 [32,.24,.36,.25,17,2],[163,.16,.245,.52,11,1],[282,.38,.16,.02,8,4],
 [132,.72,.105,.34,4,0],[222,.16,.24,.16,7,3],[69,.33,.355,.11,37,5],
 [316,.75,.12,.63,5,0],[195,.37,.18,.72,13,1]]
 for(let i=0;i<count;i++){
  const [degrees,z,reach,phase,period,type]=spots[i]??[i*137.51,.89*Math.sin(i*32.33),.063+.084*Math.cos(i)**2,(.37*i)%1,3+(i*7.3)%13,i%5]
  const a=degrees*Math.PI/180,r=Math.sqrt(1-z*z)
  const root=new T.Vector3(Math.cos(a)*r,Math.sin(a)*r,z)
  const axis=new T.Vector3(-Math.sin(a),Math.cos(a),0).applyAxisAngle(root,.35*Math.sin(i*71))
  // Sparse spherical splats are computed once, including wrapped longitude.
  const indices=[],weights=[],sigma=.046+reach*.25
  for(let y=0;y<n;y++){
   const lat=((y+.5)/n-.5)*Math.PI
   if(Math.abs(lat-Math.asin(root.y))>3*sigma)continue
   const c=Math.cos(lat),s=Math.sin(lat)
   for(let x=0;x<n;x++){
    const lon=((x+.5)/n-.5)*2*Math.PI
    const d=1-(c*Math.cos(lon)*root.x+s*root.y+c*Math.sin(lon)*root.z)
    if(d<4.5*sigma*sigma){indices.push(y*n+x);weights.push(255*Math.exp(-d/(sigma*sigma)))}
   }
  }
  regions.push({root,axis,reach,phase,period,type,age:0,energy:0,indices:new Uint32Array(indices),weights:new Float32Array(weights)})
 }
 // Time-compressed visual model. Only the fixed-step state feeds back into
 // subsequent ticks. Display interpolation never changes the next ignition.
 const hz=60, stride=tier==='lite'?3:2
 const smooth=T.MathUtils.smoothstep
 const clamp=x=>Math.min(1,Math.max(0,x))
 const pulse=(x,c,w)=>Math.exp(-(((x-c)/w)**2))
 const links=regions.map((s,i)=>regions.map((other,k)=>({
  k, strength:Math.max(0,s.root.dot(other.root)-.38)
 })).filter(l=>l.k!==i&&l.strength>0))
 const states=regions.map(()=>({}))
 let tick=0, painted=-1
 function cycle(r,s){
  // Separate deterministic random stream per active region.
  const rand=()=>((r.seed=(Math.imul(1664525,r.seed)+1013904223)>>>0)/4294967296)
  r.threshold=.73+.25*rand()
  r.charge=(.85+.46*rand())/Math.min(s.period*.16,3.8)
  r.power=.81+.19*rand()
  r.duration=s.period*(.82+.32*rand())
  r.time=0
  r.triggered=false
 }
 function reset(){
  tick=0;painted=-1
  states.forEach((r,i)=>{
   const s=regions[i]
   r.seed=(0x1234ab+Math.imul(i,701233))>>>0
   cycle(r,s)
   r.prev=r.a=s.phase
   r.stress=r.threshold*clamp(s.phase/.15)
   r.triggered=r.a>=.4
   r.kick=0;r.pending=0
  })
 }
 function advance(){
  tick++
  for(let i=0;i<count;i++){
   const r=states[i],s=regions[i]
   r.prev=r.a
   const a=r.a
   if(a<.15){
    // Neighboring events can push a loaded site over its threshold.
    r.time+=1/hz
    r.stress+=r.charge*(1+.21*Math.sin(r.time*3.2+i)+r.kick)/hz
    r.a=.15*clamp(r.stress/r.threshold)
   }else{
    // Accelerate through ignition, coast through reconnection, then settle.
    const duration=a<.35 ? Math.min(1.13,r.duration*.056):
                   a<.52 ? r.duration*.185:
                   a<.83 ? r.duration*.41:r.duration*.16
    const span=a<.35?.2:a<.52?.17:a<.83?.31:.17
    const speed=a<.35?.39+1.33*smooth(a,.15,.26):1
    r.a+=span*speed/(duration*hz)
    if(!r.triggered&&r.a>=.4) {
     r.triggered=true
     for(const link of links[i]){
      const peer=states[link.k]
      peer.pending=Math.min(1.8,(peer.pending||0)+link.strength*r.power*1.55)
     }
    }
    if(r.a>=1){
     r.a-=1; cycle(r,s)
     r.stress=r.threshold*r.a/.15
    }
   }
  }
  // Propagate simultaneously to avoid index-order bias.
  for(const r of states){
   r.kick=Math.min(1.8,r.kick*.976+(r.pending||0));r.pending=0
  }
 }
 function update(t){
  if(!Number.isFinite(t))throw new RangeError('Activity time must be finite')
  const frame=Math.max(0,t)*hz
  const target=Math.floor(frame)+1
  if(target<tick)reset()
  while(tick<target)advance()
  const fraction=frame-Math.floor(frame)
  const slot=Math.floor(frame/stride)
  const refresh=slot!==painted
  if(refresh)pixels.fill(0)
  for(let i=0;i<count;i++){
   const r=states[i],s=regions[i]
   const a=s.age=(r.prev+fraction*(r.a-r.prev+(r.a<r.prev?1:0)))%1
   const ignition=pulse(a,.195,.056)
   const mag=s.type===1||s.type===2
   s.reconnect=mag?pulse(a,.4,.056):0
   s.impulse=Math.max(ignition,s.reconnect)
   // Read-only visualization of a fast front, driven by the same eruption.
   // The jet expands then disperses well before the next ignition.
   s.wave=clamp((a-.22)/.42)
   s.compression=r.power*smooth(a,.22,.32)*(1-smooth(a,.34,.64))
   const launch=smooth(a,.151,.259)*(1-smooth(a,.29,.57))
   const residual=smooth(a,.46,.68)*(1-smooth(a,.78,1))
   const envelope=smooth(a,0,.15)*(1-smooth(a,.68,1))
   s.velocity=clamp((launch+.46*s.reconnect+.39*residual)*r.power)
   s.cooling=clamp(residual*r.power)
   s.heat=clamp(envelope*(.31+.53*ignition+.23*launch+.52*s.reconnect+.12*r.kick)*(1-.65*residual))
   s.energy=clamp(envelope*(.56+.40*ignition+.14*launch+.45*s.reconnect+.08*r.kick)*r.power)
   s.stress=clamp(a/.15)*(1-smooth(a,.15,.36))
   s.stage=a<.15?'charging':a<.21?'ignition':a<.35?'eruption':a<.52?'expansion':a<.68?'fragmentation':a<.83?'fallback':'cooling'
   if(refresh){
    const glow=clamp(.53*s.energy+.52*s.heat+.23*s.cooling)
    for(let k=0;k<s.indices.length;k++){
     const j=s.indices[k]*4,w=s.weights[k]
     pixels[j]=Math.min(255,pixels[j]+w*glow)
     pixels[j+1]=Math.min(255,pixels[j+1]+w*s.heat)
     pixels[j+2]=Math.min(255,pixels[j+2]+w*s.cooling)
     pixels[j+3]=Math.min(255,pixels[j+3]+w*s.impulse)
    }
   }
  }
  if(refresh){map.needsUpdate=true;painted=slot}
 }
 reset();update(0)
 return {regions,map,update}
}
