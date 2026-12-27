import * as THREE from 'three';
import { expect, it } from 'vitest';
import { ATMOSPHERE_SHELL } from '../src/data/scale';
import { createV2Halo } from '../src/venus/v2Halo';

it('keeps the V2 halo inside the existing Venus bounds across overview scaling', () => {
  const halo = createV2Halo();
  const tilt = new THREE.Group();
  tilt.add(halo);
  try {
    const radius = 1.96;
    halo.scale.setScalar(radius);
    tilt.rotation.set(.4, -.5, .7);
    for (const boost of [1, 5, 10]) {
      tilt.scale.setScalar(boost);
      tilt.updateMatrixWorld();
      const bounds = new THREE.Sphere().setFromPoints(
        Array.from({ length: halo.geometry.attributes.position.count }, (_, i) =>
          new THREE.Vector3().fromBufferAttribute(halo.geometry.attributes.position, i).applyMatrix4(halo.matrixWorld)),
        new THREE.Vector3(),
      );
      expect(bounds.radius).toBeCloseTo(radius * boost * ATMOSPHERE_SHELL, 5);
    }
    expect(halo.material.uniforms.shellDepth.value).toBeCloseTo(ATMOSPHERE_SHELL - 1);
  } finally {
    halo.geometry.dispose();
    halo.material.dispose();
  }
});

it('composites scattered light and transmitted starlight without drawing over the planet', () => {
  const halo = createV2Halo();
  try {
    expect(halo.material).toMatchObject({
      side: THREE.BackSide, depthTest: true, depthWrite: false, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  } finally {
    halo.geometry.dispose();
    halo.material.dispose();
  }
});
