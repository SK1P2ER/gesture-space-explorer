/** The atlas is opaque. Its DOM, hand input and simulation still advance every frame. */
export function drawBehindAtlas(mobile: boolean, atBase: boolean, atlasVisible: boolean, capturing: boolean) {
  return !mobile || !atBase || !atlasVisible || capturing;
}
