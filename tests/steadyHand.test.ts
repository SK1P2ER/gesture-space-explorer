import { describe, expect, it } from 'vitest';
import { steadySkeleton } from '../src/tracking/steadyHand';
import type { HandFrame } from '../src/tracking/types';
import { DestinationPicker } from '../src/app/destinationPicker';

function frame(t: number, x: number): HandFrame {
  return {t,hands:[{handedness:'Left',score:1,landmarks:Array.from({length:21},()=>[x,.5,0])}]};
}

describe('hand preview and atlas stability', () => {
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
