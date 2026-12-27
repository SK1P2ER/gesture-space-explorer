# Saturn V3 preview

Base commit 46bdd00. Open /?body=saturn&saturn=v3&livingSun=v6&lang=en&date=2034-05-26 on the local server. Omit saturn=v3 for the default rendering or use saturn=v2 for comparison.

The rings use layered optical depth, a generated scattering lookup, density waves and a braided F ring. Instanced ice uses six shapes, level of detail and a GGX reflection approximation. The gas layers, polar hexagon, shadowing and ring light are visual effects. They do not simulate orbital dynamics.

Use the arrows for five viewpoints. Play the 20-second tour, pause, resume, skip or replay. Use Drift for a slow orbit. Manual input interrupts the tour. Reduced motion substitutes a static close-up.

## Art inputs

Higgsfield 4096 × 4096 source generation IDs for the derived WebP maps

- Ice fracture db0b4189-eb21-4574-bb31-2319018a1d50
- Polar weather 5067a7e7-4012-4b9e-b525-2e122f09e738
- Ring dust 83781618-ae8c-4664-a5a3-8b6f10d40dab

Runtime textures use smaller tier-specific resolutions. The original inputs stay outside the app bundle.

## Verification

Run npm run typecheck, npm test and npm run build. For foreground FPS, add &debug=performance and divide the change in presentations by elapsed sample seconds. Record the drawing buffer dimensions. Compare the same date, camera state and tour segment on each device.
