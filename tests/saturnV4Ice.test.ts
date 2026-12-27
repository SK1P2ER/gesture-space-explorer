import * as THREE from 'three';
import { expect,it,vi } from 'vitest';
import { createV3Ice } from '../src/saturn/v4Ice';

it.each([['ultra',80000],['balanced',35000],['high',12000],['lite',3000]] as const)(
  'keeps eight distinct finishes and reduces triangle cost on %s', (tier,count) => {
    const profile = new THREE.Texture(), atlas = new THREE.Texture();
    const released = vi.fn();
    for (const texture of [profile,atlas]) texture.addEventListener('dispose',released);
    const ice = createV3Ice(profile,atlas,10,tier);
    const layers = ice.mesh.children as THREE.Mesh<THREE.InstancedBufferGeometry,THREE.ShaderMaterial>[];
    const getCount = () => layers.reduce((n,layer)=> n+layer.geometry.instanceCount,0);
    expect(layers).toHaveLength(3);
    expect(getCount()).toBe(0);
    ice.update(20,1,false);
    expect(getCount()).toBe(count);
    expect(layers[0].material.side).toBe(THREE.DoubleSide);
    expect(layers[0].material.forceSinglePass).toBe(true);
    const triangles = layers.reduce((n,{geometry})=> n+geometry.instanceCount*geometry.index!.count/3,0);
    // V3 averaged 5.28 triangles per grain.
    expect(triangles).toBeLessThan(count*3);
    const snapshots = layers.map(({geometry})=>geometry.attributes.aOrbitSeed.array.slice());
    ice.update(41,.5,true);
    expect(getCount()).toBe(count/4);
    const palette = new Map<number,string>();
    const dispose = vi.fn();
    for (const material of new Set(layers.map(l=>l.material))) material.addEventListener('dispose',dispose);
    layers.forEach(({geometry,material},index)=>{
      geometry.addEventListener('dispose',dispose);
      expect(material.uniforms.uTime.value).toBe(41);
      expect(material.uniforms.uIce.value).toBe(atlas);
      const {aGrain,aFinish,aOrbitSeed} = geometry.attributes;
      expect(aOrbitSeed.array.every((v,i)=>v===snapshots[index][i])).toBe(true);
      expect(aFinish.count).toBe(aGrain.count);
      for (let i=0; i<geometry.instanceCount; ++i) {
        palette.set(aGrain.getW(i),[aFinish.getX(i),aFinish.getY(i),aFinish.getZ(i)].join(','));
      }
    });
    expect([...palette.keys()].sort()).toEqual([0,1,2,3,4,5,6,7]);
    expect(new Set(palette.values()).size).toBe(8);
    ice.update(42,0,false);
    expect(getCount()).toBe(0);
    ice.dispose();
    expect(dispose).toHaveBeenCalledTimes(5);
    expect(released).not.toHaveBeenCalled();
    profile.dispose();
    atlas.dispose();
  },
);
