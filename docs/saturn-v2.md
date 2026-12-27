# Saturn V2 ice dynamics

Use /?saturn=v2&body=saturn&livingSun=v6&lang=en&date=2034-05-26. The fixed date reproduces the lighting in the preview. Choose saturn=cinematic for V1. A normal session without the flag loads neither V2 controls nor V2 textures.

The two arrows select Signature, Ring Plane, Polar, Backlit Eclipse and Ice Flyby. Flyby uses the existing close orbit and moving instanced ice. It does not put the camera inside the ring mesh. Backlit is aligned with the Sun on selection, and subsequent manual camera gestures remain available. Clean View hides the controls. Reduced motion stops the procedural weather and ice clock. The Saturn sky effect yields to the V2/V3 Venus sky override if both flags are supplied together.

## Materials

Three 4096-square Higgsfield generations supplied texture inputs and a visual reference.

- eaa64bfe-4c65-47cc-9725-967c07dfbb5b — atmospheric wisps
- dae3473e-9267-4668-83d0-3a5e75215e45 — ice facets
- 1ee211ad-6f0f-4c57-b797-8e6575e1bb9e — polar reference for the procedural hexagonal jet

The first two were tiled with overlapping edges and resampled as WebP. The V1 global belts atlas remains the 4K base map for Ultra. A separate periodic flow texture combines zonal velocity and relative thickness. The generated ring profile packs reflectance and opacity for shared lighting and shadow lookup. The D and F extensions only affect rendering. The scene geometry used for physics and navigation remains unchanged.

## Quality

Desktop Ultra, Balanced, mobile High and Lite limit close-range ice instances to 80000, 35000, 12000 and 3000 respectively. Only the close view adds the ice draw. Render pressure and mobile tracking lower the particle count and reduce shader work. Textures are selected at startup and released as a group if one fails. The high tier uses 549328 bytes of WebP assets. The GPU lighting and particle orbits are illustrative approximations.
