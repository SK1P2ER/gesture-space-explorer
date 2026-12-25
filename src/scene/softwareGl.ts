/** The names under which browsers report that the processor draws, because there is no usable graphics card. */
export const isSoftwareRenderer = (name: string) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);

/** Whether this WebGL context is drawn by the processor. Unknown (a browser that hides the name) counts as a graphics card. */
export function softwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return isSoftwareRenderer(String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''));
}
