# Mobile performance experiment

Based on v2.8.1 RC3 commit `9e1ee8663834b893bec1f95f0e7d2f4af55c86a0`. The experiment retains the package version. The branch name identifies the target release.

## Comparing the same scene

Use the following query strings on an isolated local build once a browser benchmark window is available. Keep device, quality setting (Auto), scene, camera permissions and cache conditions matched.

| Query | Behavior |
| --- | --- |
| `?debug=performance&mobilePerf=off` | Existing RC3 resolution controller and the new performance readout |
| `?debug=performance` | Mobile Auto adaptation and the same readout |
| `?mobilePerf=off` | Existing controller without the readout |
| No query | Mobile Auto adaptation, no new overlay |

The dashboard loads on demand. Tap the FPS button and choose **Set baseline** to compare later readings in the same page. **Clear** removes the sample. Reloading clears it too. Record the two runs separately for comparisons across reloads. The regular `?debug` tools remain available separately.

FPS is the rate of submitted draws from animation timestamps. Median and p95 use at most 120 recent intervals. Counters sum passes in the latest measured frame. Hand Hz measures tracker callbacks, including frames without a detected hand. No images, landmarks, or readings are sent or persisted. These figures cannot establish GPU execution time or display scan-out. The UI refreshes at most twice per second in a steady scene. A covered 3D scene can show Paused.

## Controller

Only phones and tablets using Auto enter the experimental controller. Desktop and explicit quality settings use the existing controller. The existing Low and High content tiers still own meshes, textures and their pixel ratio limits. The following rendering steps apply relative to those limits.

| Step | Scale | Presentation target | Bloom |
| --- | --- | --- | --- |
| High | 100% | 60 fps | Follows content tier |
| Balanced | 85% | 60 fps | Off |
| Economy | 75% or 65% | 30 fps | Off |

Two slow windows lower one step. Recovery needs five healthy windows. The controller settles after changes and delays retrying an unsuccessful upgrade. Input and simulation still run on every animation callback. Capture, countdown, launch and docking bypass presentation pacing. The standalone Launch Preview keeps its own renderer. The opaque atlas skips unnecessary background draws as before.

## Validation

Run `npm test -- --maxWorkers=2` for CPU unit tests. Synthetic timing sequences verify cadence and controller responses. Browser screenshots, visual quality, actual frame rates, thermal stability and real-hand latency require a separate device run.

For that run compare Redmi Chrome and iPhone Safari in both orientations. Include the city, selector, launch, landing, photo capture, tab resume and a quality change. Check frame times and control reachability with the panel closed and expanded. Check that a saved quality choice survives reload. Run a sustained session before drawing conclusions about heat or battery.
