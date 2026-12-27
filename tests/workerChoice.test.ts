import { expect, it } from 'vitest';
import { WorkerChoice } from '../src/tracking/workerChoice';

it('starts with the measured Android GPU preference and keeps fast detectors on camera restart', () => {
  const c = new WorkerChoice();
  expect(c.choose()).toBe('GPU');
  const observe = c.observe('GPU');
  for (let i=0;i<=60;i++) observe(i*40,i*40+25);
  expect(c.choose()).toBe('GPU');
});

it('discards pauses, tries the alternate on restart and compares P95', () => {
  const c = new WorkerChoice();
  const slow = c.observe('GPU');
  slow(0,1);
  slow(NaN,NaN);
  for (let i=0;i<60;i++) slow(1000+i*110,1100+i*110);
  expect(c.choose()).toBe('GPU');
  slow(7600,7700);
  expect(c.choose()).toBe('CPU');
  const slower = c.observe('CPU');
  for (let i=0;i<=60;i++) slower(i*140,i*140+110);
  expect(c.choose()).toBe('GPU');
});

it('avoids failed workers and returns to the normal detector after both fail', () => {
  const c = new WorkerChoice();
  c.failed('CPU');
  expect(c.choose()).toBe('GPU');
  c.failed('GPU');
  expect(c.choose()).toBeNull();
});
