import { expect, it } from 'vitest';
import { config } from '../src/config';
import { cameraConstraints } from '../src/tracking/camera';

const profile = '?handProfile=redmi&ultra4k=live&handWorker=auto&handModel=lite';
it('offers a smaller front-camera source without requiring a specific sensor mode', () => {
  expect(cameraConstraints(config.camera, 'Android', profile)).toEqual({
    facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 24 },
  });
});

it('compares Lite CPU and GPU with the same camera source', () => {
  expect(cameraConstraints(config.camera, 'Android', profile.replace('auto', 'gpu')))
    .toEqual(cameraConstraints(config.camera, 'Android', profile));
});

it('leaves desktop, Full and ambiguous camera profiles unchanged', () => {
  for (const [ua, search] of [['Desktop', profile], ['Android', profile.replace('lite', 'full')],
    ['Android', `${profile}&handWorker=gpu`], ['Android', `${profile}&handModel=full`], ['Android', '']]) {
    expect(cameraConstraints(config.camera, ua, search)).toEqual({
      facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 },
    });
  }
});

it('uses the compact V6 camera only when the mobile Auto worker is eligible', () => {
  const solar = '?livingSun=v6';
  expect(cameraConstraints(config.camera, 'Android', solar, true)).toEqual(cameraConstraints(config.camera, 'Android', profile));
  expect(cameraConstraints(config.camera, 'Android', solar, false)).toEqual(cameraConstraints(config.camera, 'Android', ''));
  expect(cameraConstraints(config.camera, 'Android', solar + '&mobilePerf=off', true)).toEqual(cameraConstraints(config.camera, 'Android', ''));
});
