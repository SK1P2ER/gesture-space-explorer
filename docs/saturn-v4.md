# Phase 29 · Saturn V4

Source baseline e421ad2. Use the local preview with /?body=saturn&saturn=v4&livingSun=v6&lang=en&date=2034-05-26. The default scene remains unchanged. Set saturn=v3 for the previous implementation.

The camera opens on Golden Signature, number 6 of 8. Next shows Ring Canyon and Cloud Horizon. The 20-second flyby and 30-second film use different camera paths. The film takes a snapshot of the projected anti-solar angle at launch and blends back to Golden Signature. Exact sunlight and eclipse visibility vary with date. Reduced motion offers a static close-up. Manual input cancels the rail.

Ring scattering, atmospheric extinction, moving weather and the eight ice finishes are real-time visual approximations. A radial lookup and mip filtering preserve fine ring detail at a distance. The glints are stable orbital samples with simulated lighting. No change to body positions or orbital dynamics.

## Higgsfield sources

Derived WebP assets are tiered. The six original images stay in the external QA folder, with the final image used only as art direction. The 16:9 atlas and haze are remapped for a 2:1 UV domain with a blended horizontal seam.

- Ring grain · 2cdd53e5-4497-44ca-821e-1445d330266e
- Cloud belts · 90c175ff-6153-40b1-a6ec-0880d8a81341
- Polar weather · e340eb0e-fc84-43f4-95a2-0db2d6e4336f
- Crystal fracture · 6c268873-b0dc-424e-a44a-f734d7e9b833
- Space dust · 60ddb480-cf45-406f-b92e-bcd3c235d5c3
- Composition reference · cd55f1bf-d037-49ed-a0e3-b36107067955

## Reproduction

Run npm run typecheck, npm run build and npm test -- tests/saturn. For foreground sampling enable debug=performance, disable the camera, wait for texture loading and divide the difference in presentations by elapsed sample seconds. Reject paused or interrupted passes. Use view 1 for V3 comparisons. Golden Signature fills more of the framebuffer.
