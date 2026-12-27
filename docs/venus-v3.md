# Venus V3 atmospheric realism

Start with /?body=venus&venus=v3&date=2027-05-26&livingSun=v6&lang=en. Use venus=v2 for comparison. No flag loads the original look. The date fixes the reference lighting. The visual weather clock runs independently and respects reduced motion.

The 4096-square Higgsfield microstructure source (Nano Banana 3, generation ae47b5e0-43d2-4ad7-b0fd-368361ea5795) was normalized and crossfaded at both edges to tile. The 2048 and 1024 derivatives add high frequencies over the existing V2 global density atlas. The periodic weather texture packs signed wind in RG around 0.5, and a thickness field derived from the atlas plus a Y-shaped front in B. These are visual approximations, not measured planetary data.

Ultra integrates four advected slices using exponential transmission and two offset shadow samples. Mobile high approximates the volume with three slices, low uses two. The high mobile maps total 515,148 bytes before transport overhead. Lower render scale or active mobile tracking suppresses extra shadow/detail taps. The atmosphere shell uses directional forward scattering and approximates diffuse return. No global changes to exposure, orbital positions or simulation.

For QA, compare full, half, crescent and backlit views, then zoom in and return to solar overview. Verify the orbit and belt dimming restores, and test failure of both required maps separately. Missing fine detail should still show the layered clouds.
