// Makes the phone models of Tanegashima 2127 (public/spaceport2127/*_phone.glb) from the exported ones.
//   node scripts/spaceport2127-phone.mjs <folder with the city's files> <output folder>
// Needs @gltf-transform/core, /extensions, /functions, draco3dgltf and meshoptimizer; they are not dependencies of the app.
import fs from 'node:fs'; import path from 'node:path';
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { draco, prune, weld } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf'; import { MeshoptSimplifier as Simple } from 'meshoptimizer';
const [from, to] = process.argv.slice(2); await Simple.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule() });
/** Source file, and how far (metres) a surface may move. */
const JOBS = { terminal: ['terminal_lod2', .2], launch: ['launch_lod2', .08], details: ['details_lod2', .1], highway: ['highway_lod2', .35], maglev: ['maglev_lod2', .25], residential: ['residential_lod2', .7],
  skyline: ['skyline_lod2', .45], hotels: ['hotels_lod2', .7], floating_city: ['floating_city_lod2', .3], terrain_coast: ['terrain_coast_lod2', .6], terrain: ['terrain_lod2', 3], actors: ['actors', .05],
  // The sea's colour is its depth (red): only that counts, the shallows most. It is 260 km wide: 14 bits a position would be 16 m, and showed as bands.
  ocean: ['ocean_lod0', .6] };
let all = 0;
for (const [name, [file, error]] of Object.entries(JOBS)) {
  const doc = await io.read(path.join(from, `${file}.glb`)); let before = 0, after = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const s of p.listSemantics()) if (!/^(POSITION|NORMAL|COLOR_0)$/.test(s)) p.setAttribute(s, null); // no textures
  await doc.transform(weld());
  for (const node of doc.getRoot().listNodes()) { const mesh = node.getMesh(); if (!mesh) continue; const s = node.getWorldScale(), scale = Math.max(...s.map(Math.abs));
    for (const p of mesh.listPrimitives()) {
      const index = p.getIndices(), at = p.getAttribute('POSITION'), colour = p.getAttribute('COLOR_0'), indices = new Uint32Array(index.getArray()), positions = new Float32Array(at.getCount() * 3), e = [];
      for (let i = 0; i < at.getCount(); i++) positions.set(at.getElement(i, e), i * 3);
      before += indices.length / 3; let out;
      if (name === 'ocean') { const depth = new Float32Array(at.getCount()); for (let i = 0; i < depth.length; i++) depth[i] = Math.sqrt(colour.getElement(i, e)[0]); [out] = Simple.simplifyWithAttributes(indices, positions, 3, depth, 1, [.3], null, 0, error / scale, ['ErrorAbsolute', 'LockBorder']); }
      else if (colour) { const c = new Float32Array(at.getCount() * 3); for (let i = 0; i < at.getCount(); i++) c.set(colour.getElement(i, e).slice(0, 3), i * 3); [out] = Simple.simplifyWithAttributes(indices, positions, 3, c, 3, [8, 8, 8], null, 0, error / scale, ['ErrorAbsolute', 'LockBorder']); }
      else [out] = Simple.simplify(indices, positions, 3, 0, error / scale, name === 'terrain_coast' ? ['ErrorAbsolute', 'Prune'] : ['ErrorAbsolute', 'Prune', 'Permissive']);
      after += out.length / 3; if (!out.length) { p.dispose(); continue; } p.setIndices(doc.createAccessor().setType('SCALAR').setArray(at.getCount() > 65535 ? out : new Uint16Array(out)).setBuffer(doc.getRoot().listBuffers()[0]));
    } if (!mesh.listPrimitives().length) node.setMesh(null); }
  await doc.transform(prune({ keepLeaves: true }), draco(name !== 'ocean' ? { quantizePosition: 14, quantizeNormal: 8, quantizeColor: 8 } : { quantizePosition: 22, quantizeNormal: 8, quantizeColor: 12 }));
  const out = path.join(to, `${name}_phone.glb`); await io.write(out, doc); all += after; console.log(name.padEnd(14), before, '->', after, `${(fs.statSync(out).size / 1e3).toFixed(0)} kB`);
}
console.log('triangles', all);
