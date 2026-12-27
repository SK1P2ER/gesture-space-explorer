import * as THREE from 'three';

const width = 4096;
const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;

// Radial art direction, linear RGB and normal-incidence opacity. One shared
// field keeps the shadow bands registered with the illuminated ringlets.
const stops = [
  [0,    .12, .067, .043, .03],
  [.12,  .17, .103, .083, .17],
  [.23,  .36, .191, .085, .29],
  [.268, .56, .265, .082, .76],
  [.29,  .89, .490, .123, .95],
  [.33,  .25, .100, .049, .77],
  [.398, .59, .187, .036, .85],
  [.42,  .95, .362, .045, .95],
  [.47,  .25, .114, .072, .72],
  [.51,  .12, .151, .158, .81],
  [.55,  .23, .436, .495, .89],
  [.59,  .52, .421, .279, .93],
  [.64,  .86, .563, .256, .96],
  [.668, .28, .175, .092, .68],
  [.73,  .21, .142, .098, .45],
  [.79,  .19, .164, .144, .57],
  [.844, .31, .322, .350, .65],
  [.938, .42, .365, .291, .75],
  [.978, .58, .481, .362, .74],
  [1,    .19, .122, .070, .35],
];

// Center, half-width and tint. Broader shoulders keep narrow cores visible
// through the texture's lower mip levels at a shallow viewing angle.
const threads = [
  [.051, .0017, .73, .451, .202], [.106, .0014, .89, .587, .325],
  [.223, .0021, .95, .612, .270], [.274, .0045, 1, .674, .212],
  [.292, .0067, 1, .840, .421], [.348, .0018, 1, .418, .100],
  [.409, .0075, 1, .554, .128], [.423, .0051, 1, .699, .195],
  [.516, .0024, .53, .737, .789], [.559, .0044, .73, .879, .913],
  [.635, .0065, 1, .897, .648], [.657, .0024, 1, .638, .258],
  [.756, .0015, .87, .684, .456], [.865, .0021, .75, .746, .727],
  [.971, .0021, .99, .721, .402], [.985, .0041, 1, .861, .548],
];

export function createRingProfile(): THREE.DataTexture {
  const bytes = new Uint8Array(width * 4);
  let seed = 0x26ae;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let stop = 1;
  let grain = 0;
  for (let i = 0; i < width; ++i) {
    const u = (i + .5) / width;
    while (stops[stop][0] < u) stop++;
    const a = stops[stop - 1], b = stops[stop];
    const t = smooth(u, a[0], b[0]);
    grain = .74 * grain + .26 * random();
    const stria = .12 * Math.sin(293 * u + 4 * Math.sin(41 * u)) +
      .11 * Math.sin(761 * u + 2 * Math.cos(137 * u)) + .07 * Math.sin(1837 * u);
    const gain = clamp(.79 + stria + (grain - .5) * 1.44 + .17 * random(), .13, 1.35);
    const rgba = [1, 2, 3, 4].map(k => THREE.MathUtils.lerp(a[k], b[k], t) *
      (k === 4 ? .59 + .41 * gain : gain));
    for (const [c, w, r, g, blue] of threads) {
      const d = Math.abs(u - c) / w;
      if (d > 3) continue;
      const strength = .73 * (1 - smooth(d, 0, 1)) + .27 * (1 - smooth(d, 0, 3));
      const target = [r, g, blue, .99];
      for (let k = 0; k < 4; k++) rgba[k] += (target[k] - rgba[k]) * strength;
    }
    // Cassini division, Encke and smaller breaks, relative to the existing
    // 1.18–2.33 radius mesh. Fade RGB too so mip averaging preserves contrast.
    const gap = (l: number, r: number, f: number) => smooth(u, l - f, l) - smooth(u, r, r + f);
    const coverage = smooth(u, .003, .017) * (1 - smooth(u, .994, 1)) *
      (1 - gap(.665, .726, .002) - gap(.909, .915, .001) -
       .94 * gap(.459, .468, .002) - .84 * gap(.326, .331, .001) -
       .91 * gap(.806, .81, .001) - .9 * gap(.952, .957, .001));
    for (let k = 0; k < 4; k++) bytes[i * 4 + k] = Math.round(255 * clamp(rgba[k] * coverage, 0, 1));
  }
  const texture = new THREE.DataTexture(bytes, width, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = 'Saturn radial ice profile';
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
