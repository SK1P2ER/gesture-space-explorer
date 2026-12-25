import { describe, expect, it } from 'vitest';
import { isSoftwareRenderer, softwareGl } from '../src/scene/softwareGl';

describe('a browser without a graphics card is told apart', () => {
  it('by the names real browsers report', () => {
    for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)']) expect(isSoftwareRenderer(name)).toBe(true);
    for (const name of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Mali-G57 MC2', 'Adreno (TM) 610', 'Apple GPU', 'PowerVR Rogue GE8320', 'WebKit WebGL', '']) expect(isSoftwareRenderer(name)).toBe(false);
  });
  it('and an unknown name counts as a graphics card', () => {
    const gl = { RENDERER: 1, getExtension: () => null, getParameter: () => null } as unknown as WebGL2RenderingContext;
    expect(softwareGl(gl)).toBe(false);
  });
});
