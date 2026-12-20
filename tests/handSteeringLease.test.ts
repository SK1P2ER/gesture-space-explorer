import { describe, expect, it } from 'vitest';
import { HandSteeringLease } from '../src/gestures/steer';

describe('manual landing after hand loss', () => {
  it('tolerates a short dropout, refreshes on reacquisition and releases stale steering', () => {
    const lease = new HandSteeringLease();
    const dock = { steer: { x: 1, y: -1 } };
    lease.claim(dock.steer, 0);
    lease.expire(dock, 299);
    expect(dock.steer.x).toBe(1);
    lease.claim(dock.steer, 299);
    lease.expire(dock, 301);
    expect(dock.steer.x).toBe(1);
    lease.expire(dock, 599);
    expect(dock.steer).toBeNull();
  });

  it('stops immediately with the camera and leaves a replacement input or new landing alone', () => {
    const lease = new HandSteeringLease();
    const hand = { x: 0.3, y: -0.5 };
    const dock = { steer: hand };
    lease.claim(hand, 0);
    lease.release(dock);
    expect(dock.steer).toBeNull();
    lease.claim(hand, 1);
    dock.steer = { ...hand };
    lease.expire(dock, 400);
    expect(dock.steer).toEqual(hand);
  });
});
