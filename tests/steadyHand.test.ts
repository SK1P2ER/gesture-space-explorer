import { describe, expect, it } from 'vitest';
import { settleSparsePalm, skeletonTransition, steadySkeleton } from '../src/tracking/steadyHand';
import type { HandFrame } from '../src/tracking/types';
import { DestinationPicker } from '../src/app/destinationPicker';

function frame(t: number, x: number): HandFrame {
  return {t,hands:[{handedness:'Left',score:1,landmarks:Array.from({length:21},()=>[x,.5,0])}]};
}

describe('hand preview and atlas stability', () => {
  it('moves between detections and settles by the next sample without extrapolation', () => {
    for (const dt of [16, 33, 66]) {
      const { target, sample } = skeletonTransition(frame(dt, .514), frame(0, .5), 100);
      const x = (t: number) => sample!(100 + t).hands[0].landmarks[8][0];
      expect(x(0)).toBeGreaterThan(.5);
      expect(x(dt / 2)).toBeGreaterThan(x(0));
      expect(x(dt / 2)).toBeLessThan(x(dt));
      expect(sample!(100 + dt)).toBe(target);
      expect(sample!(300)).toBe(target);
      expect(target).toEqual(steadySkeleton(frame(dt, .514), frame(0, .5)));
    }
  });

  it('snaps sweeps and fast fingers immediately, with no transition on loss or stale data', () => {
    const prev = frame(0, .5);
    const point = frame(33, .504);
    point.hands[0].landmarks[8][0] = .55;
    expect(skeletonTransition(point, prev, 100).sample!(100).hands[0].landmarks[8][0]).toBe(.55);
    expect(skeletonTransition(frame(33, .7), prev, 100).sample!(100)).toEqual(frame(33, .7));
    expect(skeletonTransition({ t: 33, hands: [] }, prev, 100).sample).toBeNull();
    expect(skeletonTransition(frame(200, .504), prev, 100).sample).toBeNull();
  });

  it('holds still through fingertip tremor and alternating spikes, but follows fine corrections and sweeps', () => {
    for (const dt of [16, 33, 66]) {
      const picker = new DestinationPicker();
      let t = 0;
      const sample = (x: number, y = .5, active = true) => {
        t += dt;
        picker.observe({ t, hand:true, pose:'point', pointer:active ? {x,y} : null, previewPoint:{x,y}, thumbsUp:false },
          [], {width:1920,height:1080}, {active:true,atlas:true,terminal:'select',selected:null,confirmByGesture:true});
        return picker.cursorAt(t,1920,1080)!;
      };
      sample(.5);
      for (const dx of [.008, -.007, .009, -.018, .022, -.019, .005]) {
        expect(sample(.5 + dx,.504)).toEqual({x:.5, y:.5});
      }
      // A curling index during pose debounce cannot yank a steady point away.
      expect(sample(.65,.72,false)).toEqual({x:.5,y:.5});
      for (let i=0;i<6;i++) sample(.523);
      expect(sample(.523).x).toBeGreaterThan(.512);
      expect(sample(.82).x).toBeCloseTo(.82);
    }
  });

  it('damps stationary noise without moving the raw gesture landmarks or delaying a sweep', () => {
    const raw = frame(33,.504);
    const result = steadySkeleton(raw,frame(0,.5));
    expect(result.hands[0].landmarks[8][0]).toBeLessThan(.502);
    expect(raw.hands[0].landmarks[8][0]).toBe(.504);
    expect(steadySkeleton(frame(66,.6),result).hands[0].landmarks[8][0]).toBeCloseTo(.6);
    expect(steadySkeleton(frame(200,.502),result)).toEqual(frame(200,.502));
    expect(steadySkeleton(frame(80,.503),{t:66,hands:[]})).toEqual(frame(80,.503));
  });

  it('keeps hands separate when detection order changes', () => {
    const pair = (t:number,x:number,y:number):HandFrame => ({t,hands:[frame(t,x).hands[0], frame(t,y).hands[0]]});
    const out = steadySkeleton(pair(33,.602,.502),pair(0,.5,.6));
    expect(out.hands[0].landmarks[8][0]).toBeLessThan(.602);
    expect(out.hands[1].landmarks[8][0]).toBeLessThan(.502);
  });

  it('filters jitter through handedness flips while keeping the current classification', () => {
    let last = frame(0, .5);
    for (let i = 1; i <= 10; i++) {
      const sample = frame(i * 33, i % 2 ? .505 : .495);
      if (i % 2) sample.hands[0].handedness = 'Right';
      last = steadySkeleton(sample, last);
      expect(last.hands[0].handedness).toBe(sample.hands[0].handedness);
      expect(Math.abs(last.hands[0].landmarks[8][0] - .5)).toBeLessThan(.002);
    }
  });

  it('does not mix hands at a crossing or when only one of the two is detected', () => {
    const near = frame(33, .502);
    near.hands.push(frame(33, .498).hands[0]);
    expect(steadySkeleton(near, frame(0, .5))).toEqual(near);
    expect(steadySkeleton(frame(66, .5), near)).toEqual(frame(66, .5));
  });

  it('tracks fast palm sweeps and isolated fingertip motion within one sample', () => {
    const sweep = frame(33, .522);
    sweep.hands[0].landmarks[8][0] = .504;
    expect(steadySkeleton(sweep, frame(0, .5))).toEqual(sweep);
    const point = frame(33, .504);
    point.hands[0].landmarks[8][0] = .522;
    const out = steadySkeleton(point, frame(0, .5));
    expect(out.hands[0].landmarks[8][0]).toBe(.522);
    expect(out.hands[0].landmarks[0][0]).toBeLessThan(.502);
  });

  it('follows a deliberate move directly from a giant to a smaller neighbour', () => {
    const picker = new DestinationPicker();
    const sample = (t:number,x:number) => picker.observe(
      {t,hand:true,pose:'point',pointer:{x,y:.5},thumbsUp:false},
      [{baseId:'giant',x:400,y:300,r:60},{baseId:'moon',x:500,y:300,r:24}],
      {width:1000,height:600},{active:true,atlas:true,terminal:'select',selected:null,confirmByGesture:true});
    sample(0,.4);
    sample(33,.404);
    expect(picker.cursorAt(33,1000,600)!.x).toBeLessThan(.402);
    expect(picker.hover).toBe('giant');
    sample(66,.5);
    expect(picker.cursorAt(66,1000,600)!.x).toBeCloseTo(.5);
    expect(picker.hover).toBe('moon');
    expect(picker.focusProgress).toBe(0);
    expect(picker.cursorAt(300,1000,600)).toBeNull();
  });
});

it('damps sparse Redmi jitter but preserves a moving finger and raw gesture coordinates', () => {
  const old = frame(0, .5), current = frame(204, .506);
  current.hands[0].landmarks[8][0] = .62;
  const result = settleSparsePalm(current, old);
  expect(result.hands[0].landmarks[0][0]).toBeCloseTo(.50216);
  expect(result.hands[0].landmarks[8][0]).toBe(.62);
  expect(current.hands[0].landmarks[0][0]).toBe(.506);
  for (const next of [frame(251, .506), frame(195, .59), frame(20, .506), {t:200,hands:[]}]) {
    expect(settleSparsePalm(next, old)).toBe(next);
  }
  current.hands[0].handedness = 'Right';
  expect(settleSparsePalm(current, old)).toBe(current);
});
