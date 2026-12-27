import { expect, it } from 'vitest';
import { config } from '../src/config';
import { cameraConstraints } from '../src/tracking/camera';

const profile = '?handProfile=redmi&ultra4k=live&handWorker=auto&handModel=lite';
it('offers a smaller front-camera source without requiring a specific sensor mode', () => {
  expect(cameraConstraints(config.camera, 'Android', profile)).toEqual({
    facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 24 },
  });
});

it('leaves desktop, Full, GPU and ambiguous camera profiles unchanged', () => {
  for (const [ua, search] of [['Desktop', profile], ['Android', profile.replace('lite', 'full')],
    ['Android', profile.replace('auto', 'gpu')], ['Android', profile + '&handModel=full'], ['Android', '']]) {
    expect(cameraConstraints(config.camera, ua, search)).toEqual({
      facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 },
    });
  }
});
