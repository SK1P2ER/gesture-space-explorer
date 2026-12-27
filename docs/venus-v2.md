# Venus V2 preview

Open /?body=venus&venus=v2&livingSun=v6&date=2027-05-26&lang=en for the reference phase. Remove date to use the running simulation. Use venus=golden for V1. Omitting both options avoids loading the new shader and maps.

The cloud source is a Higgsfield 4K grayscale generation (Nano Banana 3, job 72e9efc2-6657-4bcd-8286-01736d1b2a1a). The 6122 by 2624 source was projected onto a 2:1 atlas with overlapping longitude edges and softened poles. Detail comes from a separate high-frequency crop tiled along both axes. These are artistic density approximations, not observation data.

Texture selection occurs at entry. Desktop uses 4096+2048, mobile 2048+512, explicit low quality or a device below 2048 uses only the 1024 map. Under rendering pressure or mobile hand tracking, fine detail sampling is suppressed. The shader approximates cloud depth using offset texture layers. Only the focused view changes framing and dims guide lines and belts. The scene's body positions, simulation and global exposure are unchanged.
