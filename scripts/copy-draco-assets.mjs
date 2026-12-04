import { mkdir, readFile, writeFile } from 'node:fs/promises';

const names = ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js'];
const source = new URL('../node_modules/three/examples/jsm/libs/draco/gltf/', import.meta.url);
const destination = new URL('../public/spaceport/draco/', import.meta.url);

// Read all three files before replacing any output. A missing decoder must fail
// install/build even when a previous set of generated files is still present.
const files = await Promise.all(names.map(async name => {
  const bytes = await readFile(new URL(name, source));
  if (!bytes.length) throw new Error(`Three.js glTF Draco decoder file is empty: ${name}`);
  return { name, bytes };
}));
await mkdir(destination, { recursive: true });
await Promise.all(files.map(({ name, bytes }) => writeFile(new URL(name, destination), bytes)));
