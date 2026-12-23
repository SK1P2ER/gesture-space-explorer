/**
 * Master plan of Tanegashima 2126, in site metres (y up, pad at the origin, open sea toward +z).
 * Parts meet at these points, so change one here and both sides follow.
 */
export const PLAN = {
  /** Ground datum around the campus (the authored terminal floor; the pad deck is near y = 7). */
  terminal: {
    center: [-154, 10.3, -137] as const,
    /** Keep the whole building inside this box: P24_CAMERAS.pad looks at the launch pad from (-152, 82, -108). */
    bounds: { min: [-246, 6, -206] as const, max: [-64, 48, -84] as const },
    /** Its north wall stands at this z, under the eaves. */
    northWall: -186,
    /** The authored kerbside doors. The Launch Preview plays its passenger arrival here: leave this opening clear. */
    entrance: { x: [-160, -146] as const, z: -111, floor: 10.3 },
  },
  /** The sky bridge leaves the terminal here… */
  bridgeGate: [-84, 24, -104] as const,
  /** …and its fixed part ends at this access tower, outside the exhaust zone. Only the last span retracts. */
  accessTower: [-34, 7, -34] as const,
  /** Nothing new inside this radius of the pad centre except the retractable span (exhaust clearance). */
  padClearRadius: 40,
  missionControl: [214, 6, 40] as const,
  observationDeck: [-70, 6, 118] as const,
  /** Elevated line behind the terminal; stays below y = 20 where the launch camera passes (x -45…-15, z < -180). */
  maglev: { z: -232, deck: 17, from: -760, to: 420, stationX: -154 },
} as const;
