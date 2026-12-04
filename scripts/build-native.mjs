// Builds public/native/normal-map-v1.wasm from native/normal-map.cpp with an
// LLVM clang++ that has the WebAssembly target (set WASM_CXX, or have clang++
// on PATH). See native/README.md for the toolchain used to ship this kernel.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const cxx = process.env.WASM_CXX || 'clang++';
const output = resolve('public/native/normal-map-v1.wasm');
mkdirSync(dirname(output), { recursive: true });
const args = [
  '--target=wasm32',
  '-O3',
  '-nostdlib',
  '-ffreestanding',
  '-fno-exceptions',
  '-fno-rtti',
  '-Wl,--no-entry',
  // src/native/normalMap.ts places its buffers after __heap_base.
  '-Wl,--export=__heap_base',
  '-Wl,--strip-all',
  // normalMap() takes up to 2048 px: 32 MiB of input and output, under the 64 MiB cap.
  '-Wl,--initial-memory=131072',
  '-Wl,--max-memory=67108864',
  '-o', output,
  resolve('native/normal-map.cpp'),
];

const result = spawnSync(cxx, args, { stdio: 'inherit' });
if (result.error) {
  throw new Error(`Could not run ${cxx}: set WASM_CXX to an LLVM clang++ with the WebAssembly target.`, { cause: result.error });
}
process.exit(result.status ?? 1);
