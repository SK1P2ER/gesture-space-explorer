// Ownership, lifecycle, and memory-stability test for the Emscripten/Jolt bridge.
//
// tests/physicsWasm.integration.mjs checks the physics results; this file checks
// who owns what. It runs the module built by `npm run physics:build` and asserts:
//   * `body.delete()` really releases the native Jolt body, not just the JS wrapper
//     (probed through the world's body capacity),
//   * disposing the world first is safe: the world destroys the bodies it still
//     owns, and the surviving wrappers degrade instead of dangling,
//   * a repeated dispose and any use after dispose are rejected by Embind guard
//     rails, so nothing is freed twice,
//   * many create/step/destroy rounds do not grow the WebAssembly heap.
//
// Usage: node tests/physicsWasm.lifecycle.mjs [--rounds=N]
// `--expose-gc` additionally turns the Node.js heap sample into an assertion.
//
// Bodies are spread over a grid so the scene stays well-conditioned: this file is
// about ownership, and the physics results themselves are covered by
// tests/physicsWasm.integration.mjs.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const roundsArgument = process.argv.find((argument) => argument.startsWith('--rounds='));
const rounds = roundsArgument ? Number(roundsArgument.slice('--rounds='.length)) : 20;
if (!Number.isSafeInteger(rounds) || rounds < 2) throw new Error('--rounds must be an integer of at least 2.');

const moduleUrl = pathToFileURL(resolve('public/physics/gse_physics.js'));
const { default: createModule } = await import(moduleUrl.href);
const wasmUrl = pathToFileURL(resolve('public/physics/gse_physics.wasm')).href;
const module = await createModule({ locateFile: () => wasmUrl });

const worldDescription = (maxBodies) => ({
  gravityMps2: { x: 0, y: -9.80665, z: 0 },
  maxBodies,
  maxBodyPairs: 256,
  maxContactConstraints: 128,
});

/** Spread bodies over a grid so the scene stays well-conditioned (see the header note). */
const gridPosition = (index, columns = 5, spacingM = 2.5) => ({
  x: (index % columns) * spacingM,
  y: 2,
  z: Math.floor(index / columns) * spacingM,
});

const dynamicSphere = (index) => ({
  shape: module.CollisionShape.Sphere,
  motion: module.MotionType.Dynamic,
  massKg: 1,
  friction: 0.5,
  restitution: 0,
  positionM: gridPosition(index),
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  shapeParametersM: { x: 0.5, y: 0, z: 0 },
});

const staticFloor = () => ({
  shape: module.CollisionShape.Box,
  motion: module.MotionType.Static,
  massKg: 0,
  friction: 0.8,
  restitution: 0,
  positionM: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  shapeParametersM: { x: 30, y: 0.5, z: 30 },
});

/** C++ failures arrive as numeric exception pointers; decode and free them like the adapter does. */
const expectNativeError = (operation, text) => {
  const stack = module.stackSave();
  try {
    assert.throws(operation, (exception) => {
      if (typeof exception !== 'number') return false;
      const [, message] = module.getExceptionMessage(exception);
      module.decrementExceptionRefcount(exception);
      return message.includes(text);
    }, `expected a native error containing "${text}"`);
  } finally {
    module.stackRestore(stack);
  }
};

/** Embind itself rejects deleted handles before any native call happens. */
const expectBindingError = (operation, text) => {
  assert.throws(operation, (exception) => {
    assert.equal(exception?.name, 'BindingError', `expected a BindingError, got ${exception}`);
    return exception.message.includes(text);
  }, `expected a BindingError containing "${text}"`);
};

// --- Phase 1: the owning destructors really run --------------------------------

// A world can only hold `maxBodies` bodies, so a refused create proves that the
// slots are still taken, and a later accepted create proves they were released.
const probe = new module.PhysicsWorld(worldDescription(4));
const probeBodies = [];
for (let i = 0; i < 4; i++) probeBodies.push(probe.createBody(dynamicSphere(i)));
expectNativeError(() => probe.createBody(dynamicSphere(4)), 'Jolt could not allocate a rigid body');
probeBodies.pop().delete();
probe.createBody(dynamicSphere(4)).delete();
assert.equal(probeBodies.length, 3, 'probe bookkeeping');
for (const body of probeBodies) body.delete();
probeBodies.length = 0;
probe.delete();

// --- Phase 2: lifecycle scenarios ----------------------------------------------

// Bodies destroyed one by one release their Jolt body and are guarded afterwards.
{
  const world = new module.PhysicsWorld(worldDescription(8));
  const bodies = [];
  for (let i = 0; i < 8; i++) bodies.push(world.createBody(dynamicSphere(i)));
  for (const body of bodies) body.delete();
  for (const body of bodies) {
    expectBindingError(() => body.getState(), 'Cannot pass deleted object');
    expectBindingError(() => body.delete(), 'RigidBody instance already deleted');
  }
  const reused = [];
  for (let i = 0; i < 8; i++) reused.push(world.createBody(dynamicSphere(i)));
  for (const body of reused) body.delete();
  world.delete();
}

// Disposing only the world: it destroys the bodies it still owns, and the
// surviving wrappers report disposal instead of touching freed Jolt bodies.
{
  const world = new module.PhysicsWorld(worldDescription(8));
  const floor = world.createBody(staticFloor());
  const spheres = [world.createBody(dynamicSphere(0)), world.createBody(dynamicSphere(1))];
  world.step(1 / 60);
  world.delete();
  expectBindingError(() => world.step(1 / 60), 'Cannot pass deleted object');
  expectBindingError(() => world.delete(), 'PhysicsWorld instance already deleted');
  // Every accessor checks its own precondition first, then whether the world is gone.
  expectNativeError(() => floor.getState(), 'The physics world has been disposed');
  expectNativeError(() => floor.setLinearVelocity({ x: 0, y: 1, z: 0 }), 'Static bodies cannot have a linear velocity');
  expectNativeError(() => floor.applyForce({ x: 0, y: 1, z: 0 }), 'Forces can only be applied to dynamic bodies');
  for (const body of spheres) {
    expectNativeError(() => body.getState(), 'The physics world has been disposed');
    expectNativeError(() => body.setLinearVelocity({ x: 0, y: 1, z: 0 }), 'The physics world has been disposed');
    expectNativeError(() => body.applyForce({ x: 0, y: 1, z: 0 }), 'The physics world has been disposed');
  }
  // The surviving wrappers can still be released, and their handles are then dead.
  floor.delete();
  for (const body of spheres) body.delete();
  expectBindingError(() => floor.getState(), 'Cannot pass deleted object');
  for (const body of spheres) expectBindingError(() => body.getState(), 'Cannot pass deleted object');
  // A fresh world still works, so the disposed one left nothing dangling behind.
  const fresh = new module.PhysicsWorld(worldDescription(2));
  const body = fresh.createBody(dynamicSphere(0));
  fresh.step(1 / 60);
  body.delete();
  fresh.delete();
}

// --- Phase 3: repeated rounds and memory stability -----------------------------

const megabytes = (value) => `${value.toFixed(2)} MB`;
const sample = () => ({
  wasmBytes: module.HEAPU8.length,
  heapUsedMb: process.memoryUsage().heapUsed / 1048576,
  rssMb: process.memoryUsage().rss / 1048576,
});

const counts = { worldsCreated: 0, worldsDisposed: 0, bodiesCreated: 0, bodiesDisposed: 0, steps: 0 };
const bodiesPerRound = 16;
const stepsPerRound = 30;

const cycle = (round) => {
  const world = new module.PhysicsWorld(worldDescription(bodiesPerRound));
  counts.worldsCreated += 1;
  const bodies = [world.createBody(staticFloor())];
  counts.bodiesCreated += 1;
  for (let i = 1; i < bodiesPerRound; i++) {
    bodies.push(world.createBody(dynamicSphere(i)));
    counts.bodiesCreated += 1;
  }
  for (let i = 0; i < stepsPerRound; i++) {
    world.step(1 / 60);
    counts.steps += 1;
  }
  if (round % 2 === 0) {
    // Bodies first, then the world.
    for (const body of bodies) {
      body.delete();
      counts.bodiesDisposed += 1;
    }
  }
  // Otherwise the world is deleted while still owning all of its bodies.
  world.delete();
  counts.worldsDisposed += 1;
};

const warmupRounds = Math.min(3, rounds - 1);
const samples = [{ round: 0, label: 'start', ...sample() }];
for (let round = 1; round <= warmupRounds; round++) cycle(round);
globalThis.gc?.();
samples.push({ round: warmupRounds, label: 'after warmup', ...sample() });
const steadyState = samples[samples.length - 1];
for (let round = warmupRounds + 1; round <= rounds; round++) {
  cycle(round);
  if (round % Math.max(1, Math.ceil((rounds - warmupRounds) / 4)) === 0 || round === rounds) {
    samples.push({ round, label: 'steady state', ...sample() });
  }
}
globalThis.gc?.();
samples.push({ round: rounds, label: 'final', ...sample() });

for (const entry of samples) {
  console.log(
    `[lifecycle] round ${String(entry.round).padStart(3)} (${entry.label.padEnd(14)}) ` +
      `wasm=${megabytes(entry.wasmBytes / 1048576)} heapUsed=${megabytes(entry.heapUsedMb)} rss=${megabytes(entry.rssMb)}`,
  );
}
console.log(
  `[lifecycle] created ${counts.worldsCreated} worlds / ${counts.bodiesCreated} bodies, ` +
    `disposed ${counts.worldsDisposed} worlds / ${counts.bodiesDisposed} bodies, stepped ${counts.steps} times`,
);
assert.equal(counts.worldsCreated, counts.worldsDisposed, 'every world must be disposed');
// Even rounds dispose their bodies directly; odd rounds leave them to their world.
const worldsThatOwnedTheirBodies = counts.worldsCreated - Math.floor(counts.worldsCreated / 2);
assert.equal(counts.bodiesCreated, counts.bodiesDisposed + worldsThatOwnedTheirBodies * bodiesPerRound,
  'bodies must be disposed either directly or by their world');

// C++ allocations come out of the WebAssembly heap, so a stable heap after the
// warmup rounds is the leak signal for the native side.
const final = samples[samples.length - 1];
assert.equal(final.wasmBytes, steadyState.wasmBytes,
  `WebAssembly heap grew from ${steadyState.wasmBytes} to ${final.wasmBytes} bytes after warmup`);

const heapGrowthMb = final.heapUsedMb - steadyState.heapUsedMb;
if (typeof globalThis.gc === 'function') {
  assert.ok(heapGrowthMb < 4,
    `Node.js heap grew ${megabytes(heapGrowthMb)} after warmup, which suggests a JavaScript-side leak`);
} else {
  console.log('[lifecycle] note: run with --expose-gc to assert the Node.js heap stability too.');
}

console.log('Emscripten/Jolt lifecycle test passed.');
