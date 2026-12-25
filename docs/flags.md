# Flags and link parameters

Everything the address can switch on or point at, as the code reads it today. Keep this page in step with
`src/main.ts` (where `FLAGS` is read) and with the parsers named below.

## Feature flags (`?flags=`)

`?flags=` takes a comma-separated list, for example `?flags=picker3d,studio`. Every flag is **off by default**; the spaceport flags choose another port than the default one, Tanegashima 2127. Names
match exactly: they are case-sensitive, a space is not trimmed (`picker3d, studio` turns on only `picker3d`), and an
unknown name is ignored without an error.

| Flag | What it turns on | Status | Entry point |
|---|---|---|---|
| `astrolife` | **AstroLife 2126**, the fictional space-travel app around the explorer: its own hub over the live scene, bookings, boarding passes and souvenir links (`docs/decisions.md`, entry 21). | Experimental (README, CHANGELOG) | `src/shell/shell.ts`, loaded with `import()` only when the flag is on |
| `guided` | The Guided mission, a 5-minute passenger run. Works only together with `astrolife`. | Prototype (its own title reads "Guided mission · prototype") | `src/app/guidedMission.ts` |
| `planetarium` | The picker as a dock beside the globe, with Inspect, the journey plan and the destination preview camera. Free mode's start on Earth skips the ground view. | Opt-in; has its own CI job | `src/app/pickerFlowController.ts`, `src/scene/destinationPreviewCamera.ts` |
| `studio` | Free mode's screens 2–3 drawn as a studio of their own instead of the solar-system scene. Works only together with `picker3d`. | Spike (the code marks it `SPIKE`) | `src/scene/studioStage.ts`, `src/ui/studioLayout.ts` |
| `picker3d` | The 3D destination picker and free mode. | Opt-in | `src/app/destinationPicker.ts`, `src/ui/destinationPickerView.ts`, `src/app/pickerFlowController.ts` |
| `cinematic` | Camera views at Jezero: presets, a flyover and a golden-hour panorama. Offered only in the base view at Jezero. | Experimental (CHANGELOG) | `src/ui/cinematicControls.ts`, `src/scene/marsCinematicDirector.ts` |
| `build` | The Builder: base building at Jezero (modules on a grid, power over a sol, levels). | Experimental (CHANGELOG; the code calls it the v2.1 prototype) | `src/app/build.ts` |
| `operations` | Base operations at Jezero: moving rovers, doors and panels. Only Jezero; the moving parts run only at High quality. | Experimental (CHANGELOG) | `src/scene/baseKit/operations.ts`, `src/scene/baseKit/showcases.ts` |
| `spaceport2126` | **Tanegashima 2126**: the redesigned spaceport in the Ground View, the Launch Preview and the mission launch, with its terminal HUD. The rocket, flights and gestures are unchanged. Its code loads only with the flag; if it cannot load, the authored port opens. | Experimental, not reviewed for release | `src/scene/spaceport/index.ts`, `src/ui/spaceport/terminalHud.ts` |
| `spaceport2125` | The authored port of 2.7.0 in place of the default port, **Tanegashima 2127**. The app also opens it by itself when the city cannot load, or when the browser has no graphics card to draw it (then the bare address opens the solar system). | Fallback | `src/scene/localSpaceportScene.ts` |
| `spaceport2127` | The default port by name (`public/spaceport2127/`); it wins over the two flags above. | Default | `src/scene/spaceport2127/index.ts` |

### How flags combine

`src/main.ts` derives what runs from the flags in this order:

```text
AstroLife hub    = astrolife and not guided
Guided mission   = astrolife and guided
planetarium      = planetarium and not (AstroLife hub, Guided mission or studio)
3D picker        = not AstroLife hub, and (planetarium or picker3d or the Tanegashima ground link without Guided)
free mode        = (picker3d or planetarium) and not (Guided mission or AstroLife hub)
studio stage     = picker3d and studio
cinematic, build, operations: their own flag only, each at Jezero
spaceport 2126   = spaceport2126 and not (spaceport2127, AstroLife hub or Guided mission)
spaceport 2127   = not (spaceport 2126, spaceport2125 or no graphics card, both without spaceport2127, AstroLife hub or Guided mission)
authored port    = everything else, and whenever a design cannot load
```

What that means in practice:

| Combination | Result |
|---|---|
| `astrolife` | The AstroLife hub. The 3D picker, planetarium and free mode stay off. |
| `astrolife,guided` | The Guided mission instead of the hub. |
| `guided` alone | Nothing: the normal Explorer. |
| `astrolife,guided,picker3d` | Guided's destination step uses the 3D picker (👆 chooses instead of ✋). No free mode. |
| `planetarium` | The planetarium dock and free mode. |
| `planetarium` with `astrolife`, or with `astrolife,guided` | No planetarium: the hub or the Guided mission wins. |
| `planetarium,studio` | No planetarium, and no studio (it needs `picker3d`): the normal Explorer. |
| `planetarium,picker3d,studio` | No planetarium; the 3D picker with the studio spike. |
| `studio` alone | Nothing: the normal Explorer. |
| `picker3d,studio` | The studio spike in free mode. With Guided it stays idle: Guided's destination step keeps its own card. |
| `?base=tanegashima&site=ground` (no flag) | The Tanegashima ground view with the 3D picker, but not free mode. Not with Guided or the AstroLife hub. |
| `cinematic`, `build`, `operations` | Independent of the others and of each other; each acts at Jezero only. |

### CI coverage

The `check` job runs every unit test on each pull request. Browser suites run as `.github/workflows/ci.yml` sets them: `smoke`,
`destination-picker`, the `planetarium` subset of `tests/browser/studio.test.mjs` (also nightly in Chromium, Firefox
and WebKit) and the hidden-tab, idle-return and fresh-document cases of `camera-lifecycle`. The other browser suites run locally.

| Flag | Browser suites in CI | Local only | Unit tests of its code |
|---|---|---|---|
| `astrolife` | `smoke`, `destination-picker` | `guided`, `resume-offer`, the other `camera-lifecycle` cases | `souvenir`, `shellNav`, `shellStrings` |
| `guided` | `smoke` (1 case), `destination-picker` | `guided` (the main suite), `resume-offer`, `studio` | `guidedSession`, `guidedGesture` |
| `planetarium` | `planetarium` (and nightly) | — | `pickerFlowController` |
| `studio` | — | `studio` | `studioLayout` |
| `picker3d` | `destination-picker`, `smoke` | `resume-offer`, `studio` | `destinationPicker`, `pickerFlowController`, `pickerLayout` |
| `cinematic` | `smoke`, `destination-picker` | — | `marsCinematic` |
| `build` | `smoke`, `destination-picker` | — | `build`, `buildRules`, `buildGrab` |
| `operations` | — | — | `marsOperations` |
| `spaceport2126` | — | `spaceport-2126` | `spaceportDesign`, `spaceportDirector`, `spaceportHud` |
| `spaceport2127` | — | `spaceport-2127` | `spaceport2127`, `spaceportDesign` |

`operations` has no browser test; `studio` has browser tests only outside CI.

## Link parameters

These are read independently of `?flags=`. A value the app doesn't know is ignored, never an error.

| Parameter | Values | What it does | Read in |
|---|---|---|---|
| `?body=` | a body id, such as `saturn` (lower-cased) | Opens on that body. The Sun (the overview) is the default. Ignored when `?base=` names a base. | `src/app/deepLink.ts` |
| `?base=` | `cape`, `tranquility`, `jezero`, `conamara`, `kraken` (lower-cased); `tanegashima` is an alias for `cape` | Opens at that base and its body. Links the app writes use `tanegashima`; saved passports and routes keep the id `cape`. | `src/app/deepLink.ts` |
| `&view=horizon` | `horizon` | Stands on the ground at a showcase base (`jezero`, `tranquility`, `conamara`, `kraken`). Needs `?base=`. | `src/app/deepLink.ts` |
| `&date=` | a day (`2061-07-28`, UTC midnight) or an ISO time with its zone (`2024-04-08T18:18Z`), from year 1000 to 3000 | Opens paused at that moment. Calendar-invalid days are rejected. | `src/app/deepLink.ts` |
| `&lang=` | `en`, `my`, `ja` (exact) | The language. Without it: the one saved on this device, or Japanese. Links the app writes always name it. | `src/app/deepLink.ts` |
| `&site=ground` | `ground` | With `?base=tanegashima` (or `cape`), opens the Tanegashima ground view; see the flag table for the picker. | `src/main.ts` |
| `&previewModel=lite` | `lite` | The Launch Preview loads the lighter `tanegashima-m03-lite.glb` (an A/B variant). The ground view keeps the full model. | `src/scene/spaceportPreview.ts` |
| `&handDelegate=` | `gpu` or `cpu` (any case) | Forces MediaPipe's delegate. Without it, Safari starts on CPU and other browsers on GPU. A GPU that fails to start falls back to CPU either way. | `src/tracking/handTracker.ts` |
| `&journeysim=` | `slow` or `fail` | Simulates getting the destination ready after touchdown: `slow` holds "Preparing" for at least 4 s; `fail` waits as long, then fails the first attempt (Try again recovers). Only in a dev build or with `?debug`. | `src/app/journeyStatus.ts` |
| `?debug` | present (any value) | Debug mode: the FPS/CPU/GPU readout, the landmark overlay and config panel, and the 🩺 Diagnostics button beside Copy report (README, "Debug mode"). It also allows `journeysim`. | `src/main.ts`, `src/app/debugTools.ts` |
| `?reset` | present | Forgets everything the app saved on this device (its own `localStorage` keys), then drops `reset` from the address (README, "First visit"). | `src/app/settings.ts` |
| `#souvenir=…` | `souvenir=1&ref=…&nick=…&av=…&fl=…&cab=…` after the `#`, at most 400 characters | AstroLife's boarding-pass keepsake. Read only by the AstroLife hub (`?flags=astrolife`). Every field is checked; one bad or extra field and the hub opens on its own page instead. | `src/travel/souvenir.ts` |

### The address bar

While the app runs, the address follows the screen (`history.replaceState`): `body`, `base`, `view` and `lang` are
rewritten to match the view (the Sun, the default body, is left out; the language is always named), and `date` is kept only while the linked moment is still the one
shown. `site=ground` is written while the Tanegashima ground view is open and removed otherwise. Every other parameter, flags included, is
kept.

### What diagnostics record

The 🩺 Diagnostics report (`src/performance/diagnostics.ts`) keeps seven parameters from the address in
`page.query`: `flags`, `lang`, `base`, `debug`, `handDelegate`, `site` and `previewModel` (`QUERY_KEYS`). Every other
parameter is left out.

Each segment also records the delegate tracking actually used, in `key.handDelegate`: `'GPU'`, `'CPU'`, or `null` while
the camera isn't tracking (`src/main.ts` passes it in the diagnostics context). So a report shows the delegate even
after a GPU that failed to start fell back to CPU, whatever `?handDelegate=` asked for. A change of delegate starts a
new segment; that change alone adds no warm-up. The delegate is also shown in the HUD's tracking status (for example
"✋ Tracking (GPU)") and in debug mode's readout.
