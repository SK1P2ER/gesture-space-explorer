# Saturn cinematic preview

Use /?body=saturn&saturn=cinematic&livingSun=v6&lang=en&date=2034-05-26. The date is a lighting preset for QA. Remove it to follow the simulation clock. The new materials load only with saturn=cinematic.

Art direction follows https://www.pinterest.com/pin/892768326145818020/ with original procedural ice bands and a Higgsfield 4K cloud atlas (generation 5a53d80f-e441-419d-af3c-c70f8b09fbc8). A grayscale scan is longitude-blended and resized to 4096, 2048 and 1024 pixels wide. The radial texture is seeded and shared between the ring and atmosphere shaders. RGB controls ring color and alpha controls shadow coverage. Both shaders compute shadow position from the Sun and the actual tilted equatorial plane, without a separate shadow render. Colors, gaps, and cloud advection are illustrative.

The opt-in initial camera looks obliquely across the ring plane. Manual controls remain available. Body placement, ring radii, axial tilt and the orbit simulation are unchanged.
