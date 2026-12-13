# Astrodynamics verification references

Run `npx vitest run tests/astrodynamics.test.ts` for the reference cases. The tests use SI units internally. Their tolerances apply to the listed models, inputs, and integration settings.

| Case | Inputs and units | Step or solver setting | Reference and acceptance |
| --- | --- | --- | --- |
| Lambert transfer | Vallado Example 7-5. Earth μ = 3.986004418 × 10¹⁴ m³/s², departure position `[15945340, 0, 0]` m, arrival position `[12214833.99, 10249467.31, 0]` m, flight time 4560 s, zero-revolution prograde branch | Universal-variable solve with the default relative flight-time tolerance of `1e-13`. No integration step | Departure velocity `[2058.925, 2915.956, 0]` m/s, arrival velocity `[-3451.569, 910.301, 0]` m/s. Each vector error must be less than 0.05 m/s. [Vallado companion example](https://github.com/CelesTrak/fundamentals-of-astrodynamics/blob/8605af60f2dd1ef40f10bae99d4a1255d8018d65/software/matlab/ex7_5.m) · [poliastro velocity fixture](https://github.com/poliastro/poliastro/blob/21fd7719e89a7d22b4eac63141a60a7f1b01768c/tests/test_iod.py#L14-L27) |
| Kepler orbit | Earth point mass, semimajor axis `a = 10000000 m`, eccentricity `e = 0.3`, start at periapsis along +x and travel prograde | End at eccentric anomaly `E = π/2`, with elapsed time `(π/2 − e) / sqrt(μ/a³)` in s. Settings per method appear below | Focus-centered position `[-a·e, a·sqrt(1−e²), 0]` in m and specific energy `−μ/(2a)` in m²/s². [JPL orbital mechanics, §7.2.8](https://spsweb.fltops.jpl.nasa.gov/portaldataops/mpg/MPG_Docs/MPG%20Book/Release/Chapter7-OrbitalMechanics.pdf#page=19) |
| J₂ nodal precession | Earth μ as above, equatorial radius `6378137 m`, `J₂ = 1.08262668e-3`, circular orbit at 500000 m altitude, computed sun-synchronous inclination, starting RAAN `0 rad` | Yoshida-4 for 15 nominal periods, step of one period divided by 360, sample every 360 steps | First-order `dΩ/dt = −1.5 n J₂ (R/a)² cos(i)` in rad/s. Match the analytic helper within `1e-15 rad/s`, mean solar advance within `0.0001 deg/day`, and propagated nodal rate within `0.02 deg/day`. Also check relative energy drift below `1e-11` and relative axial angular-momentum error below `1e-13`. [NASA GSFC GDC Orbit Primer, p. 3](https://science.nasa.gov/wp-content/uploads/2023/05/GDC_OrbitPrimer.pdf#page=4) |

For the Kepler case, let `Δt` be the time to the analytical endpoint. Position tolerance is the Euclidean error. Energy tolerance is relative to the magnitude of the analytic specific energy.

| Integrator | Step setting | Position error limit | Relative energy error limit |
| --- | --- | --- | --- |
| Velocity-Verlet | Fixed step bounded by `Δt/200` | 300 m | `4e-5` |
| RK4 | Fixed step bounded by `Δt/200` | 0.2 m | `1e-9` |
| Yoshida-4 | Fixed step bounded by `Δt/200` | 0.2 m | `1e-8` |
| DOPRI5 | Adaptive with initial step `Δt/200`, `rtol = 1e-12`, and `atol = 1e-9` | 0.005 m | `1e-10` |

The interactive Earth–Mars demonstration uses [JPL approximate Keplerian elements](https://ssd.jpl.nasa.gov/planets/approx_pos.html). Its arrival residual measures numerical closure for the endpoint vectors from that model. It does not measure the accuracy of the planets' positions relative to a numerical planetary ephemeris.
