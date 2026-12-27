import * as THREE from 'three';
import { expect,it,vi } from 'vitest';
import { createV3Ice } from '../src/saturn/v3Ice';

it.each([['ultra',80000],['balanced',35000],['high',12000],['lite',3000]] as const)(
  'renders six ice shapes in three stable %s buffers', (tier,count) => {
    const profile = new THREE.Texture(), frost = new THREE.Texture();
    const released = vi.fn();
    for (const texture of [profile,frost]) texture.addEventListener('dispose',released);
    const ice = createV3Ice(profile,frost,10,tier);
    const layers = ice.mesh.children as THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial>[];
    const getCount = () => layers.reduce((n,layer)=> n+layer.geometry.instanceCount,0);
    expect(layers).toHaveLength(3);
    expect(ice.mesh.visible).toBe(false);
    expect(getCount()).toBe(0);
    expect(layers.map(l=>l.geometry.attributes.position.count)).toEqual([4,6,12]);
    const geometryDispose = vi.fn(), materialDispose = vi.fn();
    layers[0].material.addEventListener('dispose',materialDispose);
    const snapshots = layers.map(({geometry}) => {
      geometry.addEventListener('dispose',geometryDispose);
      const attr = geometry.attributes.aOrbitSeed;
      const size = geometry.attributes.aGrain;
      expect(size.count).toBe(attr.count);
      let valid = true;
      for (let i=0;i<attr.count;i++) {
        const r = attr.getY(i), y = Math.abs(attr.getZ(i));
        const extent = Math.hypot(size.getX(i),size.getY(i),size.getZ(i));
        valid &&= r>1.18 && r<2.33 && y<=.028 && extent>0 && y+1.3*extent < .075;
      }
      expect(valid).toBe(true);
      return attr.array.slice();
    });
    ice.update(20,.5,false);
    expect(ice.mesh.visible).toBe(true);
    expect(getCount()).toBe(count);
    ice.update(41,1,true);
    expect(getCount()).toBe(count/4);
    layers.forEach(({geometry,material},i)=>{
      expect(material.uniforms.uTime.value).toBe(41);
      expect(material.uniforms.uProfile.value).toBe(profile);
      expect(geometry.attributes.aOrbitSeed.array.every((v,j)=>v===snapshots[i][j])).toBe(true);
    });
    ice.update(42,0,false);
    expect(getCount()).toBe(0);
    const parent = new THREE.Group();
    parent.add(ice.mesh);
    ice.dispose();
    expect(geometryDispose).toHaveBeenCalledTimes(3);
    expect(materialDispose).toHaveBeenCalledOnce();
    expect(parent.children).toHaveLength(0);
    expect(released).not.toHaveBeenCalled();
    profile.dispose();
    frost.dispose();
  },
);
