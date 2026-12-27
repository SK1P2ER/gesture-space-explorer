# Ultra 4K experiment

Adaptive gesture experiment based on 7fc997f. Remove the query parameter to use ordinary rendering. This switch is local to the page and does not change saved quality settings.

- `?ultra4k=photo` requests a higher-resolution Settings photo from the solar scene or the Tanegashima ground renderer. Normal rendering remains in use between photos.
- `?ultra4k=live&debug=performance` also enables adaptive live rendering for mobile Auto, including iPadOS. Fixed quality settings and `mobilePerf=off` leave live resolution alone. Check actual buffer dimensions in the monitor.
- Studio, standalone launch preview and Moon postcards have their own paths. The experiment adds no new city assets, textures, model downloads or camera frames.

## How it works

The existing WebGL2 context supplies texture, renderbuffer, viewport and sample limits. ASTC and ETC2 support are capability hints only. The byte estimate includes transient headroom and is an incremental budget, not free GPU memory. At four samples the mobile ceilings are 384 MiB live and 512 MiB photo. When available, a RAM hint below 8 GiB lowers both. A browser without a hint can still run out of memory.

The 16:9 tier names are 720, 900, 1080, 1440, 1800 and 2160. The top tier caps the longer side at 3840 and total pixels at 8,294,400. Portrait swaps the axes. A tablet or wide phone retains its framing. The output can exceed physical screen resolution. Photo capture redraws the scene directly, without bloom, instead of enlarging the displayed bitmap. A failed size can fall back to a lower tier or the native frame. Context loss or a failed restore aborts capture.

With the camera off, Live starts at most at 1080. Five fast one-second windows permit promotion. Two slow windows cause demotion. If even 720 is overloaded, the ordinary governor takes over. A 15-second cooldown follows an overload. Existing presentation pacing remains in force. There is no guarantee of sustained UHD. Direct solar rendering omits bloom to avoid high-resolution composer allocations.

## Mobile hand tracking

Camera startup restores the ordinary mobile pixel budget. Tracking must deliver ten consecutive fresh callbacks (gap and processing age each at most 80 ms) before the display can start earning supersampling again. Two slow results or a callback gap over 150 ms withhold that headroom. Ten fast half-second windows at 56 FPS or above allow the next tier, starting at 720 and capped at 1080 while tracking. A half-second below 42 FPS during a trial returns to the governor. This only changes pixel selection. The photo budget, simulation and gesture semantics are independent.

Compare on the same device with Auto quality and a stationary phone. Use a fresh camera session for each URL.

- Baseline solar view uses `?lang=en&debug=performance`.
- Adaptive uses `?lang=en&debug=performance&ultra4k=live`. The existing detector is the default.
- Android only, add `&handWorker=gpu` or `&handWorker=cpu` to test a dedicated detector. Selecting `handDelegate` overrides the experiment. Unsupported browsers or worker startup errors use the ordinary detector. If an active worker fails or stalls for three seconds, the session stops and releases the camera.
- The GPU worker runs one blank frame before reporting ready (15 s startup limit including initialization). This frame never drives gestures. CPU worker startup remains bounded at 6 s. Set CAMERA_LIFECYCLE_GPU=1 for the optional cold GPU browser regression.
- The worker accepts one bitmap at a time with a maximum long side of 640 pixels. Results older than 250 ms cannot trigger gestures. The ordinary live path also bounds oversized inputs, using the video directly when already small.
- The debug dashboard exposes cumulative submissions, callbacks and frames with hands. P95 values cover up to 120 recent samples. Submission latency starts at detector dispatch and excludes camera capture and display scan-out. A synthetic camera has no hands and cannot validate pointing accuracy, jitter or selection.

## Device checks pending

Compare baseline, photo and live on Redmi Chrome, a high-end Android, iPhone and iPad Safari. Inspect PNG dimensions and framing, watermark, Share, rotation, renderer restoration, thermal stability over 30 minutes, context loss, camera shutdown and gesture latency. Check both ground and solar scenes during transitions and after hiding the tab. Unit mocks cannot demonstrate allocation success or real FPS.

### Android Phase 2 device trials

Add `&handWorker=auto` to the Auto live URL to opt in. The first start uses the GPU worker. Timing stays in memory for the current document only. For each complete block of 60 callbacks, the score is P95 of the larger of callback gap and dispatch-to-result age. A score over 80 ms tries the other worker on the next camera start. Once both scores exist the lower wins. Initialization failure falls back to the normal detector. An explicit cpu or gpu setting bypasses selection. With no handWorker parameter the ordinary detector remains the default.

The live detector can step down from 640 to 480 to 384 pixels on the long side after three slow inputs per step. Recovery requires 60 fast inputs per step. The preview retains the camera aspect. During tracking pressure the scene governor temporarily reduces decoration, bloom and resolution. Skeleton prediction is display-only, limited to 100 ms and 5.5% of the normalized image, and suppressed for ambiguous motion or reduced motion. No predicted points enter gesture decisions.

For comparisons use identical orientation, movement, thermal conditions and fresh sessions. Exclude startup, hidden windows and rotation from steady-state samples. Compare hand-present and absent windows separately. The performance dashboard counts actual detector callbacks separately from presentations. Do not count interpolated overlay frames as new detections.

### Android Phase 3 Redmi experiment

Use ?lang=en&ultra4k=live&handWorker=gpu&handProfile=redmi&handCount=2&debug=performance for the two-hand trial. Change handCount to 1 only for single-hand tasks. One-hand inference cannot recognize a two-hand pinch. Omitting handCount preserves the configured hand count. The profile is opt-in and only applies to a supported Android live worker. Fallback to the main detector retains normal settings.

The profile limits the detector bitmap long edge to 384 px from startup. If video advances during inference, a worker response can immediately trigger a new capture when the latest camera callback is at most 50 ms old. No queued images. No change to the 3 s watchdog or 250 ms stale-frame rejection. On mobile Live, three coherent measurements permit up to 180 ms and 8% display-only palm projection at low rates. Reversals and abrupt stops suppress projection. The earlier 100 ms and 5.5% bounds still apply to unconfirmed motion.

Read workerHands, workerEdge and workerSamples on the performance dashboard dataset to confirm the worker is active. workerHands is the configured maximum. Debug P95 fields cover up to 120 recent samples. copyP95Ms measures bitmap preparation. roundTripP95Ms includes inferenceP95Ms. overheadP95Ms is calculated per frame before percentile aggregation. Percentiles cannot be added to infer end-to-end latency. Counters clear when the worker stops. No camera images or hand coordinates are included in the timing data.

### Android Phase 4 rendering trial

The explicit Android live Redmi profile above requests a non-MSAA scene context for the session. This can make edges rougher even after turning tracking off. Other profiles retain the usual context settings. The GPU worker warms up using a 384 px long edge and keeps both one- and two-hand captures at the existing cap. The MediaPipe model is unchanged.

Under hand pressure in solar view, trim the decorative belts to 160 and 40 instances, give a fresh hand result the next draw opportunity and skip redundant label projections on skipped draws. This does not raise the live resolution floor. Compare sustained hand-positive windows at the same drawing buffer size. Presentation counts measure submitted frames, and submitP95Ms excludes camera acquisition and physical display latency.

### Phase 5 Redmi scheduling trial

Start with the Phase 3 URL and choose the explicit GPU worker for comparable thermal runs. The three changes below are scoped to the Android Redmi trial.

- In solar view under tracking pressure, three consecutive detections above 66.7 ms reduce the ordinary draw target to 30 Hz. Ten below 50 ms restore it. A new hand result can preempt the next scheduled draw. This is a target for scheduling, not a guarantee about the display.
- A single hand held for 750 ms across at least six observations within 0.018 normalized XY of the anchor enters a 125 ms minimum sampling interval. The first changed sample, second hand, missing hand or stale result releases the cap. Movement can wait for the next sample. Search without a hand stays active. The automatic delegate and resolution heuristics still see longer callback gaps, so evaluate their recovery separately before enabling by default.
- With tracking stopped, direct solar rendering uses FXAA up to 4,194,304 pixels. One transient RGBA8 image costs at most 16 MiB. Offscreen targets, capture, bloom and other stages bypass this pass. Starting the camera releases the image.

For a continuous 15-minute check, keep one visible tab and a fixed orientation. Separate hand-present, still and search intervals when interpreting performance. Record platform thermal status and battery readings separately. Thermal status alone cannot establish CPU or GPU temperature. Use only aggregated timings and counters for diagnosis.

### Phase 7 adaptive delegate trial

Use ?lang=en&debug=performance&ultra4k=live&handProfile=redmi&handWorker=auto&handCount=1 in Android Chrome with Auto quality. Change handCount to 2 for two-hand control. Use handWorker=cpu or handWorker=gpu for forced comparisons. Neither forced mode runs a benchmark. Default URLs and desktop behavior keep the existing policy.

The first auto start measures the same verified detector on synthetic blank 288×384 frames in sequential CPU and GPU workers. Each trial discards one warmup and compares the median of five inference durations. A blank image measures hand search only. The workers have 3.5 s and 5 s including setup. Probes and live worker startup share a 17 s budget and the existing camera and session limits still apply. Probes never request the camera or send synthetic results to gesture handlers. The page reuses complete scores per hand count. A failed live startup excludes that delegate until reload. Missing scores trigger a retry on restart. No mid-gesture switching. Read benchmarkCpuMs, benchmarkGpuMs, benchmarkWinner and benchmarkCached on the performance panel. Confirm the actual delegate against live status and worker output in case startup falls back.

The 384 px transfer limit stays fixed. Reuse resize options until dimensions change. A copy already older than 250 ms is closed before detection and reports an empty frame to release held gestures. For inference Hz count live worker replies, excluding probes and local drops. Stillness ends on finger displacement beyond 0.012 normalized XY, collective displacement beyond 0.009 or another joint beyond 0.018. Hold thresholds remain 750 ms and six samples.

During solar tracking with GPU headroom reserved for hands, the normal 0.65 scale may recover to 0.70 after five consecutive one-second windows with at least 29 ordinary draw decisions/s and five callbacks/s, mean result cost at most 92 ms and none over 120 ms. Sustained pressure, two late replies, stalls or missing samples shed the extra pixels. Cooldown is 20 seconds. Capture and non-tracking quality still follow the existing profiles.

Compare the same real hand movement, stop, fingertip motion and two-hand gestures in both forced modes and auto. Include cold starts, Camera OFF during a probe, restart and a continuous 15-minute foreground run with hand-positive windows early and late. Capture only counts, timing, resolution, battery and thermal metrics. Check charging status before interpreting battery changes.
