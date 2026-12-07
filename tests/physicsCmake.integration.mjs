// Verifies physics/wasm/CMakeLists.txt option scoping, cache hygiene, static Jolt
// linking under BUILD_SHARED_LIBS=ON, and scripts/build-physics.mjs flag forwarding.
//
// Usage: node tests/physicsCmake.integration.mjs [existing-native-build-dir]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve('.');
const physicsDir = resolve(root, 'physics/wasm');
const existingBuildDir = process.argv[2];
const cachedJoltDir = existingBuildDir ? resolve(existingBuildDir, '_deps/joltphysics-src') : null;
const joltSourceArgs = cachedJoltDir && existsSync(cachedJoltDir)
  ? [`-DFETCHCONTENT_SOURCE_DIR_JOLTPHYSICS=${cachedJoltDir.replaceAll('\\', '/')}`]
  : [];

function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  };
}

function readNormalized(filePath) {
  return readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
}

const tempRoot = mkdtempSync(join(tmpdir(), 'gse-physics-cmake-test-'));

try {
  // 1. Clean standalone configure: prefixed defaults cached, no plain Jolt keys leaked.
  {
    const buildDir = join(tempRoot, 'standalone-default');
    const res = run('cmake', [
      '-S', physicsDir,
      '-B', buildDir,
      '-G', 'Ninja',
      '-DCMAKE_BUILD_TYPE=Release',
      ...joltSourceArgs,
    ]);
    assert.equal(res.status, 0, `standalone default configure failed:\n${res.output}`);
    const cache = readNormalized(join(buildDir, 'CMakeCache.txt'));
    assert.match(cache, /^GSE_JOLT_ENABLE_OBJECT_STREAM:BOOL=OFF$/m);
    assert.doesNotMatch(cache, /^ENABLE_OBJECT_STREAM:[A-Z]+=/m);
    assert.doesNotMatch(cache, /^BUILD_SHARED_LIBS:[A-Z]+=/m);
  }

  // 2. Conflicting plain -D<name> fails loudly instead of being silently shadowed.
  {
    const buildDir = join(tempRoot, 'conflicting-plain');
    const res = run('cmake', [
      '-S', physicsDir,
      '-B', buildDir,
      '-G', 'Ninja',
      '-DCMAKE_BUILD_TYPE=Release',
      '-DENABLE_OBJECT_STREAM=ON',
      ...joltSourceArgs,
    ]);
    assert.notEqual(res.status, 0, 'expected conflicting plain -D option to fail configure');
    assert.match(res.output, /Set GSE_JOLT_ENABLE_OBJECT_STREAM, not ENABLE_OBJECT_STREAM/);
  }

  // 3. Overriding via -DGSE_JOLT_<name> succeeds without leaking plain cache keys.
  {
    const buildDir = join(tempRoot, 'override-prefixed');
    const res = run('cmake', [
      '-S', physicsDir,
      '-B', buildDir,
      '-G', 'Ninja',
      '-DCMAKE_BUILD_TYPE=Release',
      '-DGSE_JOLT_ENABLE_OBJECT_STREAM=ON',
      ...joltSourceArgs,
    ]);
    assert.equal(res.status, 0, `prefixed override configure failed:\n${res.output}`);
    const cache = readNormalized(join(buildDir, 'CMakeCache.txt'));
    assert.match(cache, /^GSE_JOLT_ENABLE_OBJECT_STREAM:BOOL=ON$/m);
    assert.doesNotMatch(cache, /^ENABLE_OBJECT_STREAM:[A-Z]+=/m);
  }

  // 4. Embedded via add_subdirectory: compare against $CACHE (not shadowed normal vars),
  // leave the parent's normal variables and BUILD_SHARED_LIBS alone, and keep Jolt static
  // even under BUILD_SHARED_LIBS=ON. Plain Jolt option cache entries are always dropped:
  // a parent's and a stale pre-#38 one look the same in the cache.
  {
    const parentSrc = join(tempRoot, 'parent-src');
    const parentBuild = join(tempRoot, 'parent-build');
    const parentCmake = [
      'cmake_minimum_required(VERSION 3.25)',
      'project(GsePhysicsParentTest LANGUAGES CXX)',
      'set(ENABLE_OBJECT_STREAM OFF CACHE BOOL "parent cache value")',
      'set(ENABLE_OBJECT_STREAM ON)',
      'set(BUILD_SHARED_LIBS ON CACHE BOOL "parent shared libs")',
      'add_subdirectory("${GSE_PHYSICS_DIR}" physics_sub)',
      'if(NOT ENABLE_OBJECT_STREAM)',
      '  message(FATAL_ERROR "Parent normal variable ENABLE_OBJECT_STREAM was clobbered.")',
      'endif()',
      'if(NOT DEFINED CACHE{BUILD_SHARED_LIBS} OR NOT "$CACHE{BUILD_SHARED_LIBS}" STREQUAL "ON")',
      '  message(FATAL_ERROR "Parent cache variable BUILD_SHARED_LIBS was modified.")',
      'endif()',
      '',
    ].join('\n');
    mkdirSync(parentSrc, { recursive: true });
    writeFileSync(join(parentSrc, 'CMakeLists.txt'), parentCmake, 'utf8');

    const res = run('cmake', [
      '-S', parentSrc,
      '-B', parentBuild,
      '-G', 'Ninja',
      '-DCMAKE_BUILD_TYPE=Release',
      `-DGSE_PHYSICS_DIR=${physicsDir.replaceAll('\\', '/')}`,
      ...joltSourceArgs,
    ]);
    assert.equal(res.status, 0, `parent subdirectory configure failed:\n${res.output}`);

    const cache = readNormalized(join(parentBuild, 'CMakeCache.txt'));
    assert.doesNotMatch(cache, /^ENABLE_OBJECT_STREAM:[A-Z]+=/m);
    assert.match(cache, /^BUILD_SHARED_LIBS:BOOL=ON$/m);
    assert.doesNotMatch(cache, /^USE_SSE4_1:[A-Z]+=/m);

    const ninja = readNormalized(join(parentBuild, 'build.ninja'));
    assert.match(ninja, /\b(libJolt\.a|Jolt\.lib)\b/i);
    assert.doesNotMatch(ninja, /\b(libJolt\.(so|dylib)|Jolt\.dll)\b/i);
  }

  // 5. A build dir configured before #38 holds the plain entries that version FORCE'd. The
  // first configure drops them, so a later -DGSE_JOLT_<name> override is not refused.
  {
    const buildDir = join(tempRoot, 'pre-38-cache');
    const seed = join(tempRoot, 'pre-38-cache.cmake');
    writeFileSync(seed, [
      'set(USE_AVX2 OFF CACHE BOOL "" FORCE)',
      'set(USE_STATIC_MSVC_RUNTIME_LIBRARY OFF CACHE BOOL "" FORCE)',
      'set(ENABLE_OBJECT_STREAM OFF CACHE BOOL "" FORCE)',
      '',
    ].join('\n'), 'utf8');
    const configure = (...extra) => run('cmake', [
      '-S', physicsDir,
      '-B', buildDir,
      '-G', 'Ninja',
      '-DCMAKE_BUILD_TYPE=Release',
      ...joltSourceArgs,
      ...extra,
    ]);
    let res = configure('-C', seed);
    assert.equal(res.status, 0, `configure over a pre-#38 cache failed:\n${res.output}`);
    const cache = readNormalized(join(buildDir, 'CMakeCache.txt'));
    assert.doesNotMatch(cache, /^(USE_AVX2|USE_STATIC_MSVC_RUNTIME_LIBRARY|ENABLE_OBJECT_STREAM):[A-Z]+=/m);
    for (const name of ['USE_AVX2', 'USE_STATIC_MSVC_RUNTIME_LIBRARY']) {
      res = configure(`-DGSE_JOLT_${name}=ON`);
      assert.equal(res.status, 0, `-DGSE_JOLT_${name}=ON after a pre-#38 cache failed:\n${res.output}`);
      assert.match(readNormalized(join(buildDir, 'CMakeCache.txt')), new RegExp(`^GSE_JOLT_${name}:BOOL=ON$`, 'm'));
    }
  }

  // 6. scripts/build-physics.mjs forwards extra CMake -D flags.
  {
    const res = run(
      process.execPath,
      [resolve(root, 'scripts/build-physics.mjs'), 'native', '--', '-DENABLE_OBJECT_STREAM=ON'],
      { GSE_PHYSICS_BUILD_DIR: join(tempRoot, 'script-build') },
    );
    assert.notEqual(res.status, 0, 'expected build-physics.mjs to forward conflicting -D flag to CMake');
    assert.match(res.output, /Set GSE_JOLT_ENABLE_OBJECT_STREAM, not ENABLE_OBJECT_STREAM/);
  }

  console.log('Physics CMake option/cache guard tests passed.');
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
