export const MOON_OBSERVATION_IDS = ['earth', 'pad'] as const;
export type MoonObservationId = typeof MOON_OBSERVATION_IDS[number];
export const MOON_OBSERVATION_NAME = { earth: 'moon.earth', pad: 'landmark.pad' } as const;

export function isMoonObservationId(id: unknown): id is MoonObservationId {
  return id === 'earth' || id === 'pad';
}
