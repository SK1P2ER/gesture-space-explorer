# Ultra 4K experiment

Base beb2095. Remove the query parameter to use ordinary rendering. This switch is local to the page and does not change saved quality settings.

- `?ultra4k=photo` requests a higher-resolution Settings photo from the solar scene or the Tanegashima ground renderer. Normal rendering remains in use between photos.
- `?ultra4k=live&debug=performance` also enables adaptive live rendering for mobile Auto, including iPadOS. Fixed quality settings and `mobilePerf=off` leave live resolution alone. Check actual buffer dimensions in the monitor.
- Studio, standalone launch preview and Moon postcards have their own paths. The experiment adds no new city assets, textures, model downloads or camera frames.

## How it works

The existing WebGL2 context supplies texture, renderbuffer, viewport and sample limits. ASTC and ETC2 support are capability hints only. The byte estimate includes transient headroom and is an incremental budget, not free GPU memory. At four samples the mobile ceilings are 384 MiB live and 512 MiB photo. When available, a RAM hint below 8 GiB lowers both. A browser without a hint can still run out of memory.

The 16:9 tier names are 720, 900, 1080, 1440, 1800 and 2160. The top tier caps the longer side at 3840 and total pixels at 8,294,400. Portrait swaps the axes. A tablet or wide phone retains its framing. The output can exceed physical screen resolution. Photo capture redraws the scene directly, without bloom, instead of enlarging the displayed bitmap. A failed size can fall back to a lower tier or the native frame. Context loss or a failed restore aborts capture.

Live starts at most at 1080. Five fast windows permit promotion, two slow windows cause demotion, and recovery waits after a drop. Existing presentation pacing remains in force. There is no guarantee of sustained UHD. Direct solar rendering omits bloom to avoid high-resolution composer allocations.

## Device checks pending

Compare baseline, photo and live on Redmi Chrome, a high-end Android, iPhone and iPad Safari. Inspect PNG dimensions and framing, watermark, Share, rotation, renderer restoration, thermal stability over 30 minutes, context loss, camera shutdown and gesture latency. Check both ground and solar scenes during transitions and after hiding the tab. Unit mocks cannot demonstrate allocation success or real FPS.
