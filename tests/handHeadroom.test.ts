import { expect, it } from 'vitest';
import { HandHeadroom } from '../src/performance/handHeadroom';

it('requires fresh, sustained input before allowing more pixels, even on a fast display', () => {
  const h = new HandHeadroom();
  expect(h.canUpscale(0)).toBe(false);
  for (let n=0; n<20; n++) h.sample(n*50,n*50+95);
  expect(h.canUpscale(1045)).toBe(false);
  for (let n=0; n<11; n++) h.sample(1100+n*50,1120+n*50);
  expect(h.canUpscale(1630)).toBe(true);
  expect(h.canUpscale(1800)).toBe(false);
  h.sample(1900,1920);
  expect(h.canUpscale(1930)).toBe(false);
});

it('tolerates an isolated slow detection and discards headroom on stop', () => {
  const h = new HandHeadroom();
  for (let i=0;i<12;i++) h.sample(i*40,i*40+20);
  h.sample(470,570);
  expect(h.canUpscale(580)).toBe(true);
  h.sample(580,680);
  expect(h.canUpscale(690)).toBe(false);
  for (let i=0;i<12;i++) h.sample(700+i*40,720+i*40);
  expect(h.canUpscale(1160)).toBe(true);
  h.reset();
  expect(h.canUpscale(1160)).toBe(false);
});
