# Continuous integration

Review the results for the commit you intend to merge. Since 2026-12-08, the `Protect main` ruleset requires five checks before anything merges into `main`: `check`, `smoke`, `destination-picker`, `planetarium` and `native & physics (gate)`. It also requires a pull request (no approvals needed), blocks force-pushes and branch deletion, and has no bypass, for admins too. A job skipped by its `if` (for example the browser suites on a docs-only pull request) counts as passed.

## What runs

The `CI` workflow runs for pull requests and pushes to `main` and `hotfix/**`. The jobs use the Node.js version in [`.node-version`](../.node-version).

| Status check | When | What it runs |
|---|---|---|
| `check (typecheck, unit tests, build)` | On every CI run | Installs dependencies from the lockfile, then runs Biome lint, TypeScript checks, unit tests, and the production build (uploading `dist/` once for the smoke shards). |
| `smoke 1/2` and `smoke 2/2 (browser, production build)` | After `check` passes | Downloads the built `dist/` artifact, serves it with the `vercel.json` security/cache headers, installs Chromium, and runs its half of production browser smoke (`SMOKE_SHARD=k/2`, enforcing zero external requests and zero CSP violations); shard 1 also runs camera checks for hidden tabs, idle returns and fresh documents. |
| `SPACE LINE (flight / arrival cards / arrival trips / production / city)` | After `check` passes | The journey from the port to Mars and back, the built app from dashboard to Passport, and the default port (`spaceport-2127.test.mjs`). The runners have no graphics card, so only `city` opens the 2127 city there, by its flag; on Windows the others open it too. |
| `smoke (browser, production build)` | After both smoke shards finish | Passes only if every smoke shard passed: one stable check name for branch protection. |
| `destination-picker 1/4` to `4/4 (browser, picker suite)` | After `check` passes | Installs Chromium and runs its quarter of the 3D destination picker's suite (`npm run test:destination-picker` with `DP_SHARD=k/4`, split by CI-measured time in `tests/browser/destination-picker.test.mjs`) on the dev server, with the planetarium job's Roboto fonts. Runs beside the smoke shards, not after them. A shard that selects no tests fails. |
| `destination-picker (browser, picker suite)` | After all four shards finish | Passes only if every destination-picker shard passed: one stable check name for branch protection. |
| `planetarium (browser, targeted studio suite)` | After `check` passes | Installs Chromium and Roboto (as `sans-serif` and `system-ui`, so phone layouts are measured with an Android phone's fonts), then runs `npm run test:planetarium`: the planetarium cases of `tests/browser/studio.test.mjs` on the dev server. On failure, uploads the failing layouts' screenshots (`planetarium-failure-screenshots`, 14-day retention). A single job with no separate gate: its own name is the required check. |
| `physics (consume Jolt WASM artifact)` | After `physics-wasm` passes | Downloads the matched `jolt-physics-wasm` artifact from the build job and runs the bridge smoke test on a fresh Node.js runner. |
| `physics (Emscripten/Jolt integration)` | On `main`/`hotfix/**`, and on PRs touching physics/CI | Restores cached Emscripten SDK and CMake/Ninja build outputs; builds the WASM module, runs the bridge smoke test, and checks the Jolt lifecycle and memory stability. |
| `physics (native C++ smoke, linux / windows-msvc)` | On `main`/`hotfix/**`, and on PRs touching physics/CI | Restores a native CMake/Ninja cache, builds `gse_physics` and runs CTest (`npm run physics:native:test`) on Linux and Windows MSVC, and verifies the `GSE_JOLT_*` CMake option and cache guards (`tests/physicsCmake.integration.mjs`). |
| `native (rebuild normal-map WASM)` | On `main`/`hotfix/**`, and on PRs touching native/CI | Rebuilds the normal-map kernel with pinned LLVM, compares it to the shipped file by SHA-256, runs the kernel and worker tests, and uploads the rebuilt `normal-map-wasm` artifact (5-day retention). |
| `native & physics (gate)` | After C++/WASM jobs finish or skip | One stable check name for branch protection over all C++/WASM jobs: passes when non-C++ PRs skip heavy runners, and fails if any required job fails or is cancelled. |

On pull requests whose changed files are strictly non-browser (`docs/`, root `*.md`, `LICENSE*`, `.github/workflows/nightly-browsers.yml`, `physics/`, `native/`, and their C++/CMake build or integration scripts), `changes` sets `browser=false` so the 7 Chromium runners (`smoke 1/2`–`2/2`, `planetarium`, `destination-picker 1/4`–`4/4`) are skipped while `check` still runs and the `smoke` and `destination-picker` gates stay green. Any change to `src/`, `public/` (including `public/native/*.wasm`), tests, configs, or `ci.yml` — as well as every push to `main` or `hotfix/**` — runs the full browser suite.

The hidden-tab case uses Chromium’s fake camera and verifies that the built app releases its live track when the tab is genuinely backgrounded. The other camera cases and feature-specific browser suites run locally when a change touches their area. Before a release, also check the deployed preview on real phones.

The physics cache is an incremental-build optimization only: a changed C++ or CMake input restores a compatible previous build directory so Ninja can rebuild affected targets. The physics build and tests still run on every CI invocation.

When set, `GSE_PHYSICS_BUILD_DIR` is a parent directory. The build script uses
its `wasm/` and `native/` subdirectories to keep the Emscripten and native
CMake toolchains separate. CI caches `physics/.cache/wasm/` for the Emscripten
job and `physics/.cache/native/` for the native jobs. The native smoke command
fails if CTest finds no tests.

## Run checks locally

Use the Node.js version in `.node-version`. Install dependencies and the pinned Playwright Chromium, then run the build and the same browser checks as CI:

```powershell
npm ci
npx playwright-core install chromium
npm run lint
npm run typecheck
npm test
npm run build
$env:SMOKE_PREVIEW = '1'
npm run test:smoke
Remove-Item Env:SMOKE_PREVIEW
$env:CAMERA_LIFECYCLE_ONLY = '^a really hidden tab holds no live camera track|^idle tab return:|^fresh document '
npm run test:camera-lifecycle
Remove-Item Env:CAMERA_LIFECYCLE_ONLY
```

To reproduce the physics job, activate the SDK version in [`physics/wasm/.emsdk-version`](../physics/wasm/.emsdk-version), then run `npm run physics:test` followed by `node --expose-gc tests/physicsWasm.lifecycle.mjs`. [Physics build requirements](physics-bridge.md#build-and-use)

## Nightly cross-engine run

The `Nightly browsers` workflow ([`nightly-browsers.yml`](../.github/workflows/nightly-browsers.yml)) runs the planetarium job's suite in Chromium, Firefox and WebKit, with the same Roboto fonts, every night at 03:17 JST and from the Actions tab (`workflow_dispatch`). A failing engine uploads `planetarium-<engine>-failure-screenshots` (14-day retention). It is not a pull-request check: it runs on a pull request only when the pull request edits the workflow file. Firefox runs with Mesa's software GL under a virtual display (`xvfb-run`, `LIBGL_ALWAYS_SOFTWARE=1`) and with WebGL forced on (`webgl.force-enabled`), because it finds no GL driver on the GPU-less runner otherwise.

To run one engine locally, install it and set `ENGINE` (`chromium`, the default, `firefox` or `webkit`):

```powershell
npx playwright-core install firefox
$env:ENGINE = 'firefox'
npm run test:planetarium
Remove-Item Env:ENGINE
```

`ENGINE_PATH` launches a browser executable other than the one `playwright-core` pins. The studio suite's touch drag uses the Chrome DevTools Protocol, so Firefox and WebKit drag the same sheet with the mouse instead.

## Vercel Preview

Vercel previews are deployed separately from GitHub CI with the Vercel CLI. The project uses Node.js 24.x. This repository does not define a GitHub workflow that deploys or tests a hosted preview. Test the deployed preview with the same commit used for CI and set `SMOKE_URL` to its deployment URL. For a protected preview, supply the `VERCEL_AUTOMATION_BYPASS_SECRET` environment variable only in an authorized environment.

```powershell
$env:SMOKE_URL = 'https://<preview>.vercel.app'
npm run test:smoke
Remove-Item Env:SMOKE_URL
```

## Require CI on `main`

If the team enables branch protection or a ruleset, require pull requests and the status checks listed above. GitHub lists a check name once the workflow has reported it. Apply the same policy to `hotfix/**` if those branches are used for releases.
