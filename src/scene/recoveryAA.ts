import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

// One RGBA8 scratch image at most 16 MiB. Larger UHD photos bypass this pass.
const MAX_PIXELS = 4 * 1024 * 1024;

/** Edge smoothing for a direct-to-screen canvas created without MSAA. */
export class RecoveryAA {
  private texture?: THREE.FramebufferTexture;
  private quad?: FullScreenQuad;
  private readonly inverseSize = new THREE.Vector2();

  release() {
    this.texture?.dispose();
    this.texture = undefined;
    if (this.quad) (this.quad.material as THREE.ShaderMaterial).uniforms.tDiffuse.value = null;
  }

  render(renderer: THREE.WebGLRenderer) {
    if (renderer.getRenderTarget()) return;
    const { drawingBufferWidth: w, drawingBufferHeight: h } = renderer.getContext();
    if (!w || !h || w * h > MAX_PIXELS) {
      this.release();
      return;
    }

    // Keep the small FXAA program across camera toggles. Only the direct
    // scene's already tone-mapped pixels are copied, never the camera overlay.
    this.quad ??= new FullScreenQuad(new THREE.ShaderMaterial({
      ...FXAAShader,
      uniforms: { tDiffuse: { value: null }, resolution: { value: this.inverseSize } },
      toneMapped: false, depthTest: false, depthWrite: false,
    }));
    if (this.texture?.image.width !== w || this.texture.image.height !== h) {
      this.release();
      this.texture = new THREE.FramebufferTexture(w, h);
      this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
      this.inverseSize.set(1 / w, 1 / h);
      (this.quad.material as THREE.ShaderMaterial).uniforms.tDiffuse.value = this.texture;
    }
    renderer.copyFramebufferToTexture(this.texture);
    this.quad.render(renderer);
  }
}
