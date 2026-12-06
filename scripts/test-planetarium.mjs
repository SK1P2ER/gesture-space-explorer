import { spawnSync } from 'node:child_process';

const DEFAULT_PATTERN = 'planetarium|Jezero Planetarium|Tanegashima switcher';
const env = {
  ...process.env,
  STUDIO_ONLY: process.env.STUDIO_ONLY !== undefined ? process.env.STUDIO_ONLY : DEFAULT_PATTERN,
};
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'tests/browser/studio.test.mjs'], {
  stdio: 'inherit',
  env,
});
process.exit(result.status ?? 1);
