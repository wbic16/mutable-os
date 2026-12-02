# Scroll geometric rendering and adaptive levels of detail

Scroll now keeps the paper on the canvas as the camera pulls away. In the two-letter fixture, both letters still showed real type at 40%. At 25% and 10%, each visible line of ink followed the corresponding line in the live editor. The first letter retained its indentation, alignment, illustration, annotation colours and tether attachment. Double-clicking the paper resumed editing with the previous selection. The feature flag `scrollGeometricRendering` is enabled by default. The researcher can still select Structural or Semantic in Map view. [Configuration](src/configuration.ts) · [Map controls](src/features/scrollspace/research/desk.tsx)

## What geometry Mutable already had

| Source | Geometry and lifetime | Use in this change |
| --- | --- | --- |
| Original Speedy editor | Cells retained measured offsets, dimensions and previous offsets. Row operations could group Cells by their vertical coordinate. | Design reference. The running Solid editor uses a different Cell implementation. |
| Solid character address index | Maps canonical Cell and code-point boundaries to DOM elements and UTF-16 offsets. It tracks DOM changes during input. It has no retained width, height or visual-line identifier per Cell. | The native flow supplies the authoritative start and end of a browser Range. The read-only flow supplies equivalent boundaries without acquiring editable Cells. |
| Caret and range measurement service | A frame cache supplies client-space caret/range rectangles. A second cache retains requested ranges in unscaled occurrence-relative coordinates, keyed by mount generation, revision and width. Unmount and explicit layout invalidation release occurrence geometry. | The retained range API continues to serve passage and annotation clients. Width comparisons use unscaled layout precision so changing camera scale does not invalidate a stable block. |
| Standoff overlay frame | Converts browser fragments to the annotation container's coordinates and shares each requested range among decoration consumers for the frame. | The first layout sample shares the same range callback. Durable semantic fragments can be recorded alongside visual lines. The existing effect registry, SVG layers and colours still paint the annotations. |
| Document and virtual-row layout | CSS owns paper margins, flow, block boxes, media and constrained scrollers. The virtualizer retains measured row sizes and estimates unseen rows. Its estimates describe block height, not individual text lines. | Keep those document containers and virtual rows mounted across fidelity changes. Sample actual browser lines for newly visible text. |

The old automatic research map summarised a document into structural or semantic landmarks. The earlier single-document Fit overview also had a separate drawing path. Neither furnished authoritative visual lines for unmounted paragraphs. One whole-text Range on a missing block layout supplies those bounds without a new per-Cell DOM measurement loop. No disk format or external dependency was added. [Original layout](src/library/original/modules/speedy/editor-new-2.js) · [Character addresses](src/rendering/character-address.ts) · [Measurements](src/runtime/measurements.ts) · [Legacy Fit drawing](src/features/scrollspace/overview.ts)

## From a measured block to distant ink

The shared measurement service retains plain numbers for visual lines, one reusable SVG path, flow height and measured annotation fragments. Coordinates belong to the unscaled block surface. Vertically overlapping glyph fragments can share a line despite mixed sizes or superscripts. Coloured segments keep gaps between disjoint fragments. Each line paints at 29% of its measured glyph height with muted opacity. A proxy retains shaped text runs underneath the ink for logical boundaries and range access. Empty lines retain the native editor's minimum height. Images, layout containers and specialist blocks keep their native renderers. [Block geometry](src/rendering/block-render-geometry.ts) · [Reading runs](src/rendering/reading-runs.ts) · [Text rendering](src/rendering/standoff-editor-view.tsx)

The session cache holds up to 4,096 content-and-width entries. The stamp includes text, typography, alignment, indentation, local origin, layout-affecting run styles, font-load generation and scoped font changes. A fresh width gets a separate entry. A changed stamp replaces the affected layout on demand. Changing annotation paint can reuse the line path. Content edits in a live editor defer fresh thumbnail geometry until it is needed. Camera translation and uniform scaling reuse local coordinates.

A cold Document enters through the existing source resolver. Only visible or pinned occurrences enter the rendering path. Cold sources enter one at a time, and leaving the viewport removes pending work. A paragraph without a matching snapshot first lays out its text in its real formatting context, briefly using native Cell span boundaries without editable Cells. It then measures the lines and replaces the individual spans with styled runs. In a deep fit, virtual text flows admit up to 12 missing rows per scheduled batch. Source acquisition, first layout and the remaining per-block DOM are still appreciable costs.

## Fidelity and interaction

The populated Space uses effective font size in CSS pixels. Samples from up to eight measured blocks per paper provide a median type size and average annotation count. Visible document count, estimated or measured mounted text-block count and annotation density raise thresholds under load. At low pressure, the proxy entry threshold is 4.7 pixels and its exit threshold is 5.6 pixels. Live text leaves its band below 8.2 pixels and re-enters at 9.7 pixels. The camera can move within either band without exchanging renderers. The existing paper/editor admission budget and viewport culling still apply. [Policy](src/features/scrollspace/detail.ts) · [Paper lifecycle and camera](src/features/scrollspace/populated.tsx) · [Virtual rows](src/rendering/virtual-text-flow.tsx)

A paper body offers double-click or keyboard Enter to edit. The sheet frame remains available for spatial operations. Active editing, composition, selection bookmarks and gesture ownership have priority. The existing paper, annotations and source identity carry through the transition. A pending trackpad commit now finishes before an explicit camera reset, Fit or reveal, so it cannot subsequently displace the chosen view. Document edits use the existing dirty state and manual Save command.

Tethers, passage links and waypoints use their existing identities and occurrence handles. Read-only paragraphs publish a range-addressable handle with logical code-point boundaries. Persistent semantic paint retains the established rendering definitions. Distant annotation strokes can use a screen-space width of 0.65 pixels while their endpoints stay in world space. Specialized paragraphs with embedded surfaces, note anchors or alternate readings retain native layout. Their renderer can cost more than an ordinary line proxy. Existing explicit research modes remain available. [Spatial rendering](src/features/scrollspace/populated.tsx) · [Sticky associations](src/features/scrollspace/sticky-association.tsx)

## Comparative screenshots

Each pair uses the same two annotated Michelangelo letters, camera anchor, viewport and paper width. The first letter exercises right, centre, left and justified alignment, indentation, mixed typography, semantic ranges, a block tether and an image. The baseline uses the previous rendering policy through the feature flag.

| Zoom | Previous | Geometric rendering |
| --- | --- | --- |
| 100% | [Before](docs/qualification/scroll-geometry/before-100.png) | [After](docs/qualification/scroll-geometry/after-100.png) |
| 52% | [Before](docs/qualification/scroll-geometry/before-52.png) | [After](docs/qualification/scroll-geometry/after-52.png) |
| 40% | [Before](docs/qualification/scroll-geometry/before-40.png) | [After](docs/qualification/scroll-geometry/after-40.png) |
| 25% | [Before](docs/qualification/scroll-geometry/before-25.png) | [After](docs/qualification/scroll-geometry/after-25.png) |
| 10% | [Before](docs/qualification/scroll-geometry/before-10.png) | [After](docs/qualification/scroll-geometry/after-10.png) |

The browser check independently read the 100% glyph bounds and decoded the actual proxy SVG. Across every measured line in the first letter, maximum ink error in x, y or width was zero at 25% and below 0.0001 unscaled CSS pixels at 10%. The compact underlying text differed by up to 0.5625 pixels. Paper height stayed within 0.001 pixels of 834.265625 throughout. All measured semantic SVG fragments retained their stroke and fill colours. Their maximum positional or size difference was 0.0002 unscaled CSS pixels. The test also checked image bounds, a resolved tether endpoint and restoration of selection boundaries 2–7. [Geometry assertions](scripts/qualify-scroll-geometry.mjs) · [Interaction checks](docs/qualification/scroll-geometry/interaction.json)

## Cost and responsiveness

The browser harness opens independent Vault files using the production storage routers. Counts cover the canvas subtree. Time includes camera delivery, five animation frames and, at the two lowest zoom levels, waiting for the visible source projections. Some rows can still be finishing paint. Heap figures are Chrome's sampled JavaScript heap for the page. These single-run headless measurements include machine scheduling and concurrent qualification activity. They do not measure physical trackpad-to-display latency.

| Space and zoom | Visible papers | Editable paragraphs before → after | Canvas elements before → after | Time before → after | Heap before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 at 100% | 2 | 21 → 21 | 3,656 → 3,657 | 59 → 58 ms | 70 → 67 MiB |
| 2 at 52% | 2 | 21 → 0 | 3,656 → 3,525 | 101 → 135 ms | 72 → 69 MiB |
| 2 at 40% | 2 | 0 → 0 | 62 → 3,525 | 134 → 92 ms | 64 → 72 MiB |
| 2 at 25% | 2 | 0 → 0 | 76 → 735 | 114 → 122 ms | 65 → 77 MiB |
| 2 at 10% | 2 | 0 → 0 | 76 → 735 | 86 → 99 ms | 65 → 79 MiB |
| 20 at 100% | 3 | 21 → 21 | 3,670 → 5,354 | 61 → 86 ms | 71 → 78 MiB |
| 20 at 25% | 20 | 0 → 0 | 400 → 8,837 | 96 → 650 ms | 69 → 127 MiB |
| 20 at 10% | 20 | 0 → 0 | 400 → 7,201 | 94 → 191 ms | 70 → 133 MiB |
| 100 at 100% | 3 | 21 → 21 | 3,670 → 5,354 | 56 → 61 ms | 71 → 71 MiB |
| 100 at 25% | 30 | 0 → 0 | 580 → 11,075 | 113 → 1,659 ms | 70 → 150 MiB |
| 100 at 10% | 70 | 0 → 0 | 1,300 → 24,224 | 113 → 8,032 ms | 73 → 247 MiB |

At 10% the 100-Document Space had 70 papers inside the viewport and its overscan. The new renderer displayed 433 ink paths and zero editable paragraphs at the sample. The camera scale was observable after 83 ms. Bringing the visible projections in took about eight seconds. The previous map could display 70 summaries in 113 ms. Retaining the real composition therefore has a substantial first-visit time and memory cost. At the same scale the 20-Document Space had already loaded its sources at 25%, and made zero new native Range calls during the transition. [2 Documents before](docs/qualification/scroll-geometry/before-2.json) · [after](docs/qualification/scroll-geometry/after-2.json) · [20 before](docs/qualification/scroll-geometry/before-20.json) · [after](docs/qualification/scroll-geometry/after-20.json) · [100 before](docs/qualification/scroll-geometry/before-100.json) · [after](docs/qualification/scroll-geometry/after-100.json)

The two-letter Space built 21 block layouts and recorded 22 cache hits by 25%. Moving between 10% and 10.5% and panning an already rendered view each caused zero new range reads or geometry builds. Newly exposed content incurred genuine measurement costs. For example, the transition to 10% in the 100-Document data recorded 2,474 range reads and 1,650 element bounding-box reads across the page. Cache hits count explicit snapshot lookups. Simple reuse of an already displayed path requires no lookup.

A separate 1,000-paragraph Fit Document trial went from 19 editable paragraphs to zero at approximately 1% zoom. First ink appeared after 296 ms. The harness reached its threshold of more than 950 read-only paragraphs after 22.6 seconds (967 at sample). Reset to 100% restored a bounded editing window. Cold fitting an entire long Document remains a slow operation. The cache is in memory, so reopening the application also incurs first-layout costs. [Long-document fit](docs/qualification/scroll-geometry/long-fit.json)

## Regression coverage and reproduction

TypeScript checks and 60 tests in eight focused suites passed. The suites exercise geometry merging, Unicode boundaries, hysteresis, invalidation among 200 cached blocks, native editing, range rendering, composition, research routing, resources, tethers and trackpad input. Browser checks also exercise note creation and linked passages, waypoint pins at 20%, explicit structural and semantic maps, source handoff, spatial Undo and manual saves. A 128-paragraph single-document Fit retained the focused native editor and its 3–8 selection at 6.4%, with 102 read-only rows at the sample. Returning to Flint preserved the camera and canonical revision. Resizing a proxy and changing its font triggered fresh geometry. Adding a paint-only underline triggered zero line rebuilds. The Scroll typing check counted zero repository snapshots, canonical boundary reads, network requests or geometry builds during committed input. [Browser checks](scripts/qualify-scroll-geometry.mjs) · [Research checks](scripts/qualify-scroll-research.mjs) · [UI checks](scripts/qualify-scroll-ui.mjs)

On the real Flint typing fixture (499 characters, eight paragraphs), median synchronous input work was 4.2 ms before and 5.2 ms after. The 95th percentile was 9.2 ms before and 9.0 ms after. Both reported zero snapshots and unrelated Vault-row work. Headless frame p95 rose from 61.3 to 326.8 ms in the concurrent sample. Repeating the new build with no other qualification running gave a synchronous median of 4.1 ms, a p95 of 7.0 ms and a frame p95 of 67.6 ms. These observations cannot isolate a change in user-visible latency. [Measured distributions](docs/qualification/scroll-geometry/flint-typing.json) · [Typing benchmark](scripts/benchmark-flint-typing-browser.mjs)

To reproduce with Chrome and Playwright Core available, run the following in the repository. Set `PLAYWRIGHT_MODULE` to the module path if installed separately. Each run creates an isolated temporary Vault.

```sh
SPACE_LIFECYCLE_PROOF=geometry BENCHMARK_OUTPUT=/tmp/scroll-geometry node scripts/qualify-persistent-space.mjs
```

Use `SCROLL_GEOMETRY_BASELINE=1` for the previous policy, `SCROLL_GEOMETRY_DOCUMENTS=20` or `100` for larger collections, and `SCROLLSPACE_PARAGRAPHS=1000` for the deep-fit test. The exact line comparisons use the annotated two-letter fixture. Additional fonts, bidirectional scripts and third-party interactive block types warrant browser and device coverage before extrapolating those numeric error bounds.
