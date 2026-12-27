import * as THREE from 'three';

const budgets = { ultra: 80000, balanced: 35000, high: 12000, lite: 3000 };

// Each family pair shares topology, so six silhouettes cost only three draws.
// Extents and orbital heights below are artistic fractions of the planet radius.
const shapes = [
  [1.20,.28,.43,.57], [.83,.69,.62,.72], // crystals and broken chips
  [1.15,.60,.49,.26], [.79,.93,.84,.65], // angular and porous chunks
  [1.05,.42,.99,.85], [1.17,.92,.75,.39], // dusty slabs and large fragments
];

function population(level: number, count: number, radius: number) {
  const base = level === 0 ? new THREE.TetrahedronGeometry(1)
    : level === 1 ? new THREE.OctahedronGeometry(1) : new THREE.IcosahedronGeometry(1);
  const geometry = new THREE.InstancedBufferGeometry();
  // Weld the flat-shaded faces. Normals are evaluated per facet in the fragment shader.
  const vertices: number[] = [], index: number[] = [];
  const ids = new Map<string,number>();
  const p = base.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const point = [p.getX(i), p.getY(i), p.getZ(i)];
    const key = point.map(x => x.toFixed(5)).join(',');
    if (!ids.has(key)) {
      ids.set(key, vertices.length / 3);
      vertices.push(...point);
    }
    index.push(ids.get(key)!);
  }
  base.dispose();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 2.36);
  let state = 0x2821d + 31 * level;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const orbits = new Float32Array(4 * count);
  const grains = new Float32Array(4 * count);
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    const family = shapes[2 * level + (i % 2)];
    orbits[j] = random() * Math.PI * 2;
    orbits[j + 1] = 1.185 + 1.14 * random();
    // Inclined dust, intermediate chips, and a thin, dense bed of larger ice.
    orbits[j + 2] = [.028,.014,.008][level] * (random() - random());
    orbits[j + 3] = random();
    const extent = [.00135,.0031,.0075][level] * (.34 + .66 * random());
    for (let k = 0; k < 3; k++) grains[j + k] = extent * family[k] * (.79 + .41 * random());
    grains[j + 3] = family[3] * (.88 + .24 * random());
  }
  geometry.setAttribute('aOrbitSeed',new THREE.InstancedBufferAttribute(orbits,4));
  geometry.setAttribute('aGrain',new THREE.InstancedBufferAttribute(grains,4));
  geometry.instanceCount = 0;
  return geometry;
}

export function createV3Ice(profile: THREE.Texture, iceAtlas: THREE.Texture, radius: number, tier: keyof typeof budgets) {
  iceAtlas.wrapS = iceAtlas.wrapT = THREE.RepeatWrapping;
  iceAtlas.colorSpace = THREE.NoColorSpace;
  iceAtlas.needsUpdate = true;
  const mesh = new THREE.Group();
  mesh.name = 'Saturn layered ice';
  mesh.visible = false;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uProfile:{value:profile}, uIce:{value:iceAtlas}, uRadius:{value:radius},
      uTime:{value:0}, uClose:{value:0}, uHeight:{value:1},
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uProfile;
      uniform float uRadius, uTime, uHeight, uClose;
      attribute vec4 aOrbitSeed, aGrain;
      varying vec3 vOffset, vToSun, vToEye;
      varying vec4 vIce;
      varying vec2 vUV, vFinish;
      void main() {
        float r = aOrbitSeed.y;
        float seed = aOrbitSeed.w;
        float orbit = aOrbitSeed.x + .017*uTime/(r*sqrt(r));
        float y = aOrbitSeed.z * cos(orbit + 6.283*seed);
        vec3 p = vec3(r*cos(orbit),y,-r*sin(orbit));
        mat3 basis = mat3(modelMatrix);
        float k = 1./(uRadius*dot(basis[0],basis[0]));
        vec3 eye = ((cameraPosition-modelMatrix[3].xyz)*basis)*k - p;
        float dist = max(.0001,length(eye));
        vToEye = eye/dist;
        vToSun = normalize((-modelMatrix[3].xyz*basis)*k - p);
        vec4 band = textureLod(uProfile,vec2((r-1.18)/1.15,.5),0.);
        float t = max(0.,-dot(p,vToSun));
        float lit = smoothstep(.981,1.019,length(p+t*vToSun));
        float through = smoothstep(-.001,.001,-y*vToSun.y);
        lit *= exp(-through * band.a / max(.35,abs(vToSun.y)));
        vFinish = vec2(aGrain.w,lit);
        vec3 mineral = mix(vec3(.58,.73,.86),vec3(.60,.46,.33),smoothstep(.67,.9,aGrain.w));
        vIce.rgb = mix(mineral,band.rgb,.34);

        vec4 center = modelViewMatrix*vec4(p*uRadius,1.);
        float pixel = max(.000001,-2.*center.z/(uHeight*projectionMatrix[1][1]*uRadius*length(basis[0])));
        float size = max(max(aGrain.x,aGrain.y),aGrain.z);
        float coverage = min(1.,size/pixel);
        float visible = smoothstep(.025,.07,dist)*smoothstep(.035,.58,band.a);
        vIce.a = uClose*coverage*coverage*visible*exp(-2.*band.a*smoothstep(-.001,.001,-y*vToEye.y));
        // Collapse fully unresolved grains instead of rasterizing transparent pixels.
        if (vIce.a < .009 || center.z >= 0.) { gl_Position = vec4(2.,2.,2.,1.); return; }
        float chip = fract((float(gl_VertexID)+2.)*(.61+seed*8.3));
        vec3 offset = position * (.64+.48*chip);
        offset.x += .19*offset.z*(seed-.5);
        offset *= aGrain.xyz/(size*coverage);
        float spin = seed*33. + uTime*(.05+.20*seed);
        float roll = aOrbitSeed.x + uTime*(.12-.24*seed);
        offset.xy = mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*offset.xy;
        offset.yz = mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*offset.yz;
        vOffset = offset;
        vUV = vec2(seed*13.,aOrbitSeed.x)+.21*(position.xy+position.z*vec2(.52,.37));
        gl_Position = projectionMatrix*(center + modelViewMatrix*vec4(offset*size*uRadius,0.));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uIce;
      varying vec3 vOffset, vToSun, vToEye;
      varying vec4 vIce;
      varying vec2 vUV, vFinish;
      void main() {
        vec3 n = normalize(cross(dFdx(vOffset),dFdy(vOffset)));
        float frost = texture2D(uIce,vUV).r;
        float rough = clamp(vFinish.x + .32*(frost-.5),.24,.94);
        float nl = dot(n,vToSun);
        float nv = max(.01,dot(n,vToEye));
        vec3 h = normalize(vToEye+vToSun+vec3(.00001));
        float nh = max(0.,dot(n,h));
        float vh = clamp(dot(vToEye,h),0.,1.);
        // GGX distribution, Schlick-GGX visibility and dielectric Fresnel for water ice.
        float a2 = rough*rough*rough*rough;
        float d = 1.+nh*nh*(a2-1.);
        float k = .125*(1.+rough)*(1.+rough);
        float vis = .25 / ((nv*(1.-k)+k)*(max(0.,nl)*(1.-k)+k));
        float spec = a2/(3.14159*d*d)*vis*(.018+.982*pow(1.-vh,5.))*max(0.,nl);
        float forward = pow(max(0.,-dot(vToEye,vToSun)),6.);
        float diffuse = .24 + .81*max(0.,nl) + max(0.,-nl)*(.24+.49*forward);
        vec3 color = vIce.rgb * (.096 + vFinish.y*diffuse*(.63+.86*frost));
        color += vec3(1.,.90,.73)*vFinish.y*min(3.,6.*spec + .28*pow(1.-min(1.,nv),4.));
        gl_FragColor = vec4(color,vIce.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const total = budgets[tier];
  const viewport = new THREE.Vector4();
  const layers = [.80,.16,.04].map((fraction, level) => {
    const count = Math.round(fraction * total);
    const geometry = population(level,count,radius);
    const layer = new THREE.Mesh(geometry,material);
    layer.name = ['Frost and chips','Broken and porous ice','Slabs and fragments'][level];
    layer.raycast = () => {};
    layer.onBeforeRender = renderer => {
      material.uniforms.uHeight.value = Math.max(1,renderer.getCurrentViewport(viewport).w);
    };
    mesh.add(layer);
    return { layer, count };
  });
  return {
    mesh,
    update(timeSeconds:number, close:number, conserve:boolean) {
      const fade = THREE.MathUtils.smoothstep(close,0,1);
      mesh.visible = fade > 0;
      material.uniforms.uTime.value = timeSeconds;
      material.uniforms.uClose.value = fade;
      for (const { layer, count } of layers) {
        layer.geometry.instanceCount = mesh.visible ? Math.round(count*(conserve ? .25 : 1)) : 0;
      }
    },
    dispose() {
      mesh.removeFromParent();
      for (const {layer} of layers) layer.geometry.dispose();
      material.dispose();
    },
  };
}
