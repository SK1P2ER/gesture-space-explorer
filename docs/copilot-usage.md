# Using GitHub Copilot in this repository

This guide helps contributors use Copilot for changes to Gesture Space Explorer. Copilot suggestions are a starting point: check them against the code, tests, and project documentation before accepting or sharing them.

## Give Copilot useful context

- Describe the behavior you want, the relevant screen or interaction, and any constraints. Include a focused file or symbol when you know it.
- Ask Copilot to trace existing behavior before proposing a change. Prefer extending the project's existing helpers and patterns over introducing a parallel implementation.
- For feature flags and URL behavior, consult [flags.md](flags.md). For physics boundaries and units, consult [physics-bridge.md](physics-bridge.md). For CI coverage and required checks, consult [ci.md](ci.md).
- Keep requests and changes focused. Ask for the smallest change that solves the problem, and call out any user-visible behavior change.

## Review suggestions before accepting them

- Verify assumptions against the current source and tests; do not rely on generated explanations as the source of truth.
- Preserve the app's privacy model: camera processing is on-device, and the app should not introduce unnecessary external requests or transmit camera data. The production smoke tests enforce zero external requests and zero CSP violations.
- Treat validation, resource ownership, cleanup, and failure handling as part of the feature. Do not mask errors with success-shaped fallbacks.
- Keep documentation in sync when a change affects documented behavior, flags, setup, or CI.
- Do not put credentials, private user data, or other secrets into prompts, source files, test fixtures, or logs.

## Validate the change

Use the Node.js version recorded in `.node-version`. After installing dependencies with `npm ci`, choose checks that cover the changed area:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

These are the repository's main static, unit-test, and production-build checks. For browser behavior, run the relevant browser suite described in [ci.md](ci.md); not every browser suite runs on every pull request. Physics or native changes need the corresponding commands and toolchains documented in [physics-bridge.md](physics-bridge.md).

Before handing off, inspect the diff, confirm only intended files changed, and report which checks ran and any that could not be run. Pull requests to `main` must satisfy the required checks listed in [ci.md](ci.md).

## Deployments

Copilot should not deploy this project. Every deployment, including previews, requires the owner's approval; see [deploy.md](deploy.md) for the deployment procedure.
