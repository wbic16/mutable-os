# Scrollspace Phase 1 · The unfurling Scroll

1 December 2026 · Mutable OS / Flint

**Open an existing Document in Flint and select Scrollspace in the formatting bar.** The active Document tab’s menu also offers **Open in Scrollspace**. Drag the background or scroll with a trackpad to pan. Alt-wheel zooms around the pointer. The navigation bar provides zoom, reset, Fit Width, Fit Document, Return to Scroll and Return to Flint. With the viewport focused, the arrow keys pan, + and − zoom, 0 resets scale and Home returns to the Scroll. Flint’s existing library and inspector toggles remain available.

The retained editor passed the 64- and 1,000-paragraph checkpoints at 50%, 100%, 125% and 200%. When **Fit Document** needs a scale below 50%, it opens a lightweight overview. **Return to Editing** takes the author back to their passage at its previous zoom. Fits at 50% or above stay directly editable.

## Actual Flint application

The screenshots show an in-memory copy of Michelangelo’s January 1524 letter to Ser Giovan Francesco Fattucci, with 6,232 characters across its text blocks. The first image shows the editable text and its standoff annotations. The second shows the fitted preview of the same tab.

![Reading at 100 percent in Flint, showing the opening of the January 1524 letter on an editable paper surface](docs/qualification/scrollspace/reading.png)

![Fit Document at 39 percent, with the full January 1524 letter visible inside its surrounding viewport](docs/qualification/scrollspace/overview.png)

## Implementation

**A. Scale-aware virtualisation.** The document-content element is both the visible scrollport and the virtualiser’s scroll element in compact Flint. In spatial mode its CSS layout width and height are the available screen dimensions divided by zoom. A positive uniform transform at the top-left expands or contracts that scrollport to exactly fill its grid cell. This puts native scroll offsets, client height, ResizeObserver row sizes, estimated row heights, overscan rows and reveal destinations in world CSS pixels. Only DOM rectangle differences need division by cumulative scale. The browser accounts for scaled content extents through normal layout. This removes the need for a synthetic extent estimator or a second geometry cache.

The coordinate provider explicitly identifies a scrollport using that contract. Eligible text flows retain their virtualiser across unity. Existing eligibility checks still govern mixed content and other hosts. Focused rows, the editing window, cross-block endpoints, pointer interaction and composition use the existing pins. A reveal of the final row aligns to its start because the browser’s maximum scroll offset now includes navigable space beyond the paper. [Coordinate contract](src/runtime/local-coordinates.ts) · [Virtual flow](src/rendering/virtual-text-flow.tsx)

**B. Unfurling.** A 760-world-pixel paper surface contains the existing root outlet. Its height follows layout. CSS padding on the world gives the author space to move past each edge. The paper and its world wrappers use `display: contents` in ordinary Flint. Within Scrollspace, an open Liminal frame allows its principal text to flow to the outer viewport. Supplementary bodies and native embedded controls retain their own scrolling. The fixed-size Page check retained its authored 420 × 240 dimensions. [Surface stylesheet](src/features/scrollspace/scrollspace.css) · [Liminal frame](src/features/liminal/view.tsx)

**C. Camera.** Each retained occurrence owns its camera, navigation controls and gesture listeners. The adapter uses the existing Canvas pointer-anchored zoom calculation, frame-coalesced previews, pointer capture and gesture cancellation. Native wheel/trackpad scrolling remains available. The background handles drag acquisition. The text editor, CodeMirror and form fields retain their input contracts. Chrome and projection-level overlays sit outside the scaled viewport. Tools that position text-related decorations can resolve the content coordinate frame separately from the host window frame. [Presentation](src/features/scrollspace/presentation.tsx) · [Canvas interaction helper](src/features/canvas/interactions.ts) · [Retained host](src/application/document-sessions.ts) · [Gloss margin geometry](src/features/gloss/presentation.tsx)

**Lightweight overview.** The initial unrestricted fit mounted all 1,000 short paragraphs and took 2.37 seconds. The approved scope expansion introduces a read-only canvas for fits below the qualified editing range. It uses the retained paper’s dimensions, mounted block positions and cached virtual row bounds. Mounted text is drawn in its block font, offscreen virtual paragraphs appear as density bands, and embedded controls appear as silhouettes. The bitmap is generated once on Fit. The retained editor stays mounted and inert while the preview owns focus. [Overview renderer](src/features/scrollspace/overview.ts) · [Virtual row lookup](src/rendering/virtual-text-flow.tsx)

**D. Switching and persistence.** `scrollspace` defaults on and entry is explicit. The active retained tab keeps its projection, root outlet, mounted editor, canonical history and opened file binding. Entering records the conventional scroll offset. Exiting records the camera and restores that offset. The existing session guard handles ongoing composition, selection gestures and pending host operations. Returning through a keyboard control can restore focus to the editor. All camera state dies with the occurrence. The manual Save command, resource format and per-resource dirty tracking use their existing implementations. [Flag](src/configuration.ts) · [Tab menu](src/application/document-application-capabilities.tsx) · [Toolbar](src/rendering/document-style-bar.tsx) · [Retained document view](src/rendering/transient-document-view.tsx)

In the new 1,000-short-paragraph run, Fit Document produced a 9 × 693 pixel bitmap. The command handler took 22.1 ms, and the probe including four animation frames took 115 ms. The editor registry recorded zero mounts or unmounts. All 16 mounted paragraphs remained present before, during and after the overview. A typing attempt in the preview left the text and canonical revision unchanged. Return to Editing restored focus, the selected boundaries 3–8, the editing scale and both scroll offsets. The January letter produced a 297 × 693 pixel preview and retained all 12 of its editors.

## Correctness evidence

| Case | Observed result |
|---|---|
| Native and legacy-compatible content | The real Flint browser fixture admitted native Ink. Host tests rendered the ordinary block DTO path into a retained tab. The disabled flag omitted both entry controls and spatial wrappers. Two independent Flint occurrences of the same resource shared an edit and retained independent presentation modes. |
| Long documents | Both 64- and 1,000-paragraph fixtures retained the active mount and the selected character boundaries 10–14 through 50%, 100%, 125%, 200% and back. The annotated letter stress fixture mounted 17–18 text editors during that sequence. At each scale an explicit reveal of the first or final paragraph reached the requested caret at boundary 17. On the final compact 1,000-paragraph run, reveal plus four animation frames took 277–781 ms. Native insertion, Undo and Redo passed at each of the four distinct scales on both fixtures. |
| Coordinate accuracy | On the January letter, the temporary SVG highlight’s edges agreed with a native Range to within one screen CSS pixel at every tested scale. Pointer-centred zoom preserved the world point to within 0.8 screen CSS pixels. Fit Width left a total horizontal gutter of 47.94 px against the requested 48 px. |
| Input | Native Chromium input inserted text into the original mount. Undo/Redo reproduced the expected text. A clipboard event replaced selected text and Undo restored it. A cross-block copy preserved the intervening newline. CDP IME composition committed and cancelled successfully. Requesting Return to Flint during composition kept the editor in place. The expanded 64-paragraph check also zoomed while composing. With focus on the viewport, Right Arrow panned 64 pixels. With focus in text, Shift–Right Arrow extended the selection by one character. |
| Rich structures | A Page with an open Liminal east panel retained its note. Its principal overflow computed to visible. CodeMirror accepted input, a native textarea accepted replacement text, and their DOM identities and contents survived a round trip. |
| Growth and navigation | A 4,000-character paste grew the January letter’s paper from 1,775 to 2,587 world px. Undo restored 1,775 px. The expanded virtual fixture grew from 5,208 to 6,020 px and returned to 5,208 px. A 40 px background drag moved the viewport by 40 px. Camera interactions produced zero repository changes. A presentation round trip restored both native scroll offsets. |
| Save | An isolated vault served a native Ink document and the historical Raven block tree from `data/raven.json`. Both stayed clean on entry. Editing marked each dirty and left its file untouched until Ctrl-S. A fresh workspace then reopened the original filename with the same resource and paragraph identities. The file contained the edit. Returning to Flint retained the editor and Undo restored its previous text. [Save regression](src/application/document-save.test.tsx) |
| Second engine | Headless Firefox 159.0 retained the virtual flow, native caret and editor mount through the four scales on a 64-paragraph document. Browser text insertion and canonical Undo passed. Fit Document retained 19 editors and focused Return to Editing. Activating it with Enter restored the original editor and its selected text. Firefox coverage was narrower than the Chromium matrix. |

Physical trackpads, OS clipboard permissions, assistive technology and the placement of platform IME candidate windows require device testing. The browser procedure uses actual Chromium input for typing, drag and IME, and DOM clipboard events for structured clipboard assertions. [Browser qualification](scripts/qualify-scrollspace.mjs) · [Occurrence and flag tests](src/application/document-host-presentations.test.tsx)

## Editing performance

The real Flint typing benchmark opened the February 1507 letter, edited its 499-character paragraph and displayed a stub vault with 1,001 entries. The first paired comparison used four fresh Chromium processes per representation in Flint, Scrollspace, Scrollspace, Flint order. It preceded the final camera CSS changes. Each process ran two consecutive bursts of 40 alternating insert/delete events. The second burst measures warmed, sustained use. The table gives the mean of the two run-level p50s and p95s and the larger maximum, all in milliseconds. The next animation-frame callback precedes physical display presentation. [Harness](scripts/benchmark-flint-typing-browser.mjs) · [Recorded measurements](docs/qualification/scrollspace/results.json)

| Representation and presentation | Burst | Handler p50 / p95 / max | Queued caret p50 / p95 / max | Next frame p50 / p95 / max |
|---|---|---:|---:|---:|
| Compact Flint | First | 3.6 / 8.5 / 49.1 | 0.1 / 0.2 / 1.1 | 30.8 / 429.3 / 929.8 |
| Compact Scrollspace | First | 3.7 / 6.4 / 26.5 | 0.1 / 0.2 / 0.7 | 32.2 / 252.9 / 818.7 |
| Compact Flint | Warm | 3.0 / 4.2 / 5.2 | 0.1 / 0.2 / 0.4 | 24.0 / 42.9 / 57.5 |
| Compact Scrollspace | Warm | 3.0 / 4.0 / 4.4 | 0.1 / 0.2 / 1.7 | 24.7 / 38.6 / 49.3 |
| Expanded Flint | First | 11.0 / 17.2 / 31.7 | 0.0 / 0.2 / 0.3 | 35.0 / 213.5 / 1,256.3 |
| Expanded Scrollspace | First | 9.4 / 15.3 / 16.4 | 0.0 / 0.2 / 0.2 | 29.8 / 205.7 / 325.5 |
| Expanded Flint | Warm | 8.2 / 12.0 / 13.8 | 0.0 / 0.1 / 0.2 | 25.6 / 36.4 / 41.5 |
| Expanded Scrollspace | Warm | 10.7 / 13.9 / 16.6 | 0.0 / 0.2 / 0.7 | 33.2 / 57.3 / 88.1 |

First-input handler samples in Scrollspace were 26.5 and 7.7 ms for compact text, 10.8 and 12.1 ms for expanded text. The final compact runs in Scrollspace and flag-disabled Flint each observed 1,000 unrelated Explorer rows, zero row mutations and zero vault browse or discovery calls during the instrumented burst. All paired first bursts recorded 40 canonical edits, zero snapshots, reference rebuilds, projection rebuilds, service requests, worker starts and unrelated sentinel annotation/payload reads. The reference rebuild counter detects the repository’s general validation/planning route indirectly. Compact text used the resident inline path for every edit. The warmed compact handler p95s were similar. Expanded Scrollspace had the higher warmed aggregate, with frame p95s of 80.2 and 34.5 ms in its two runs. A second four-process comparison after the camera CSS changes found warmed handler p95s of 11.6 and 12.4 ms in Scrollspace versus 11.6 and 12.1 ms in Flint. Warm frame p95s were 38.9 and 36.1 ms in Scrollspace versus 34.4 and 50.7 ms in Flint. Each of the 160 instrumented edits used the bounded inline commit path. The initial expanded-text slowdown did not recur consistently. Physical display latency remains unmeasured.

## Camera performance and lifecycle

A 30-frame zoom probe on the January letter initially caused 6,860 Range reads. Standoff geometry now distinguishes a common transform from a change in local text layout. Font, wrapping, edit, mount and viewport-dependent exclusion changes still schedule measurement. Giving the scale custom property local CSS scope and retaining the paper as a composited surface also removed most of the measured zoom delay. Translation uses native scrolling. [Standoff measurement changes](src/rendering/standoff-editor-view.tsx) · [Camera stylesheet](src/features/scrollspace/scrollspace.css)

| January letter, 30 intervals | Frame p50 / p95 / max, ms | Intervals over 25 ms | Range / element rectangle reads |
|---|---:|---:|---:|
| Continuous horizontal pan | 16.7 / 337.9 / 366.7 | 3 | 0 / 29 |
| Continuous pointer zoom | 16.7 / 20.8 / 30.2 | 1 | 0 / 59 |
| Idle | 16.6 / 17.4 / 17.7 | 0 | 0 / 0 |

The interval count is a proxy for missed frames. The headless run does not count frames presented by a physical compositor. Cold pan still had occasional long stalls. Four return/re-entry cycles on the February letter retained the same principal editor. At each exit and re-entry the observer counts settled at 14 ResizeObservers, eight IntersectionObservers and two MutationObservers. The camera’s three viewport listeners were released on exit and rebound once on entry. A round trip including two animation frames on each side took 502–690 ms in that run. Entry alone on the January letter measured 87 ms. [Liminal instrumentation reused by the benchmark](scripts/qualify-liminal-flint.mjs)

## Qualification limits and Phase 2 decisions

- **Overview fidelity.** The overview represents the paper at the time Fit Document was invoked. It approximates text wrapping and unmounted paragraph heights. Return to Editing for live annotations, embedded controls and precise passage selection. Reopening the overview captures subsequent changes.
- **Local performance.** Cold pan tails, distant reveal latency and the expanded-text warm comparison merit headed profiling on the target machine. Keep the compact/expanded comparison and independent geometry and canonical-work counters. Mixed structures retain their existing native eligibility.
- **Liminal notes.** Investigate whether existing footnotes and marginal notes can appear automatically as spatial sticky notes using the same owned note and passage associations. Test one note with multiple referents and two simultaneous views before selecting a placement format.
- **Future strand growth.** Determine how to surface a geometric collision and offer an explicit placement choice while preserving the author’s arrangement. Only an authored command may create a junction or shared block. Strand authoring, spatial notes, persistent views and reading paths remain later milestones.

## Regression checks and build

All 174 tests in the ten targeted suites passed. They cover retained hosts, manual saving and reopening, Canvas gesture ownership, local coordinates, virtual navigation, inline editing cost, range rendering, Liminal frames, clipboard routing and CodeMirror input. The client and server passed `npm run typecheck`. The production client and server built with `npm run build`. Vite reported its large-chunk size warning.

The browser qualifier additionally exercises the native input gateway, per-paragraph mount identity, selection boundaries, canonical commits and unrelated Explorer row mutations. The JSON includes per-run handler, queued-caret and frame timing distributions for the first and sustained bursts, as well as individual first-input samples. [Measurements](docs/qualification/scrollspace/results.json) · [Browser regression checks](scripts/qualify-scrollspace.mjs)

## Reproduction

From the repository root, these commands use an in-memory document copy and an isolated Chrome profile. The manual-save regression uses a temporary vault.

```sh
BENCHMARK_COMPACT=1 BENCHMARK_SCROLLSPACE=1 SCROLLSPACE_QUALIFY=1 \
  SCROLLSPACE_PARAGRAPHS=1000 BENCHMARK_OUTPUT=/tmp/scrollspace-long \
  BENCHMARK_SKIP_CPU_PROFILE=1 BENCHMARK_SKIP_SCREENSHOT=1 \
  node scripts/benchmark-flint-typing-browser.mjs

BENCHMARK_COMPACT=1 BENCHMARK_SCROLLSPACE=1 SCROLLSPACE_QUALIFY=1 \
  SCROLLSPACE_INTERACTIONS=1 BENCHMARK_OUTPUT=/tmp/scrollspace-input \
  BENCHMARK_SKIP_CPU_PROFILE=1 BENCHMARK_SKIP_SCREENSHOT=1 \
  node scripts/benchmark-flint-typing-browser.mjs
```

To reproduce the extreme-fit comparison, add `SCROLLSPACE_FIT_STRESS=1` to the 1,000-paragraph command. This selects a dense fixture of short paragraphs and checks mount events and input ownership across Fit Document and Return to Editing.

For timing comparisons, set `SCROLLSPACE_COMPARE=1 BENCHMARK_VAULT_SIZE=1000` and alternate `BENCHMARK_SCROLLSPACE=0` and `1` in separate processes. Set `BENCHMARK_COMPACT=0` for expanded text. `SCROLLSPACE_FLAG=0` exercises disabled Flint. For Firefox, set `SCROLLSPACE_FIREFOX_MODULE` to the installed Playwright module matching the local Firefox binary, with `SCROLLSPACE_PARAGRAPHS=64`. The browser qualifier writes its JSON and screenshots under `BENCHMARK_OUTPUT`.
