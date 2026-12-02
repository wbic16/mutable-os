# Shared occurrence performance qualification

1 December 2026

**Keep unrestricted multi-surface Scrollspace behind the Phase 2B review gate.** A minimized Flint window still patched its hidden copy of the edited paragraph once per input. Two exposed copies both measured their own annotations. Five and ten live copies multiplied that presentation work. The canonical transaction continued to touch only the edited paragraph and its dependencies. The first architectural decision is whether a logically hidden host may give up its live DOM and later reconstruct it from the current resource.

## Method

The real Flint benchmark opened a copy of the February 1507 Michelangelo letter, kept its authored standoff annotations, and edited the same 499-character paragraph with 1,000 unrelated Explorer entries. Each process alternated 20 single-character insertions with 20 backward deletions, twice, through the normal input gateway. After the timed bursts it also checked native Chrome character input and canonical Undo. All native-document bindings and listings used by the typing matrix were isolated fixtures. The Portal acceptance run separately wrote physical native files. [Typing harness](scripts/benchmark-flint-typing-browser.mjs) · [Portal acceptance](PORTAL_PHASE_1A_IMPLEMENTATION_REPORT.md)

The matrix used fresh Chrome 158.0.8127.37 processes and fresh profiles, sequentially on the same Apple M1 Mac. Compact and expanded text were measured in alternating order. The main headless pass used a 3,100 × 990 CSS pixel viewport and SwiftShader. A separate headed comparison used Chrome’s default GPU. The control disabled Portals. The closed-manager condition enabled them. The other conditions exercised the same workspace services. Browser frame callbacks include scheduling and waiting for the next frame. Their timing is distinct from physical input-to-display latency. [Matrix runner](scripts/run-shared-occurrence-matrix.mjs)

| Condition | Fixture and interpretation |
|---|---|
| Flint alone / manager closed | The ordinary Flint paragraph owns input, once with Portals disabled and once with the manager dormant. |
| Space alone | Open the persistent Space, then close the ordinary document tab. Keep the Flint shell and Explorer available for the unrelated-row sentinel. Exactly one retained document session remains. |
| Space + hidden Flint | Minimize the real Flint desktop window through its lifecycle controller. Verify that its document host reports invisible and retained. Type in Scrollspace. |
| Space + visible Flint | Show both papers on the wide qualification desktop. The Space owns input and the ordinary Flint text stays exposed. A point inside each rendered paragraph was hit-tested in the visibility probe. |
| One / five / ten related Portals | Seed the owning document’s versioned cluster through a canonical metadata operation, then show it in the real manager. All panels target the edited paragraph. The stress fixture arranges scrollable panels in rows below the principal passage, keeping its input and the panel headers accessible. |
| Unrelated / collapsed / hidden Portals | Five panels target other paragraphs, or five related definitions remain in a collapsed or hidden cluster. The latter two cases release child-rooted sessions. |

An initial stress grid could cover the edited paragraph. Its related-Portal timing samples were discarded. Fresh replacements ran after the reverse sweep with an explicit hit test on the principal paragraph and every panel header. Each published related-Portal condition uses that exposed layout.

The first burst counts canonical changes, projection rebuilds, DOM mutations, native geometry reads, observer instances, repository subscriptions and unrelated Explorer work. Browser performance counters measure style and layout. The warmed burst removes the extra mutation and geometry observers. Its input timing still includes the ordinary benchmark’s status, snapshot, service and worker sentinels. “Cold” here means the first typing burst after mounting, focusing and settling the host. [Fixture and attribution](scripts/qualify-shared-occurrences.mjs)

## Distributions

Across 52 fresh browser processes, 4,160 input events contributed to the timed distributions. Each cell below shows warmed **p50 / p95 / maximum** in milliseconds, pooled over two independent 40-event bursts. The CSV includes first-burst and warmed distributions for synchronous handler time, next frame, queued caret work and settled time. Percentiles use nearest rank, with the median averaging the two central observations. With two processes per condition, the maxima and p95 values are sensitive to machine load. [Raw per-event samples and counters](docs/qualification/shared-occurrences/typing-runs.jsonl) · [First and warmed distributions](docs/qualification/shared-occurrences/typing-distributions.csv)

### Headless, software renderer

| Presentation | Compact handler | Compact next frame | Expanded handler | Expanded next frame |
|---|---:|---:|---:|---:|
| Flint control | 2.6 / 3.5 / 10.8 | 21.4 / 38.5 / 83.6 | 7.8 / 11.8 / 17.7 | 24.6 / 35.2 / 42.3 |
| Space alone | 1.7 / 1.8 / 2.0 | 16.6 / 17.4 / 17.6 | 5.8 / 7.2 / 8.8 | 16.7 / 17.5 / 18.0 |
| Space + minimized Flint | 3.0 / 3.9 / 4.4 | 16.7 / 17.3 / 17.6 | 8.9 / 10.4 / 12.4 | 16.6 / 17.6 / 20.8 |
| Space + visible Flint | 4.0 / 5.4 / 6.1 | 30.3 / 39.1 / 50.3 | 12.3 / 15.1 / 18.1 | 35.0 / 41.4 / 45.7 |
| Flint, manager closed | 2.5 / 3.5 / 4.1 | 21.0 / 64.3 / 85.0 | 10.1 / 14.8 / 32.1 | 33.0 / 122.2 / 255.2 |
| 1 related Portal | 4.2 / 5.7 / 10.6 | 36.9 / 61.1 / 100.9 | 13.0 / 18.1 / 20.1 | 37.7 / 84.1 / 113.7 |
| 5 related Portals | 9.5 / 14.6 / 15.7 | 77.2 / 117.2 / 175.1 | 30.4 / 45.6 / 49.3 | 88.3 / 160.7 / 281.0 |
| 10 related Portals | 14.9 / 20.0 / 22.5 | 111.0 / 149.1 / 306.7 | 44.0 / 52.4 / 55.9 | 115.6 / 153.2 / 297.8 |
| 5 unrelated Portals | 2.5 / 2.8 / 3.5 | 18.9 / 21.5 / 25.3 | 7.4 / 10.2 / 15.1 | 23.1 / 33.5 / 37.6 |
| 5 collapsed Portals | 2.5 / 2.9 / 3.2 | 20.1 / 22.5 / 25.3 | 6.6 / 8.1 / 15.4 | 21.8 / 26.5 / 34.8 |
| Hidden 5-Portal cluster | 2.6 / 3.2 / 4.9 | 19.7 / 23.8 / 25.2 | 7.0 / 9.0 / 16.0 | 23.0 / 28.4 / 34.6 |

### Headed, default GPU

| Presentation | Compact handler | Compact next frame | Expanded handler | Expanded next frame |
|---|---:|---:|---:|---:|
| Flint, manager closed | 1.9 / 2.0 / 2.3 | 16.7 / 17.5 / 20.7 | 5.9 / 6.7 / 10.1 | 18.9 / 24.7 / 29.6 |
| 5 related Portals | 6.6 / 8.7 / 9.2 | 29.8 / 33.8 / 40.7 | 18.4 / 21.3 / 25.0 | 41.6 / 46.3 / 48.9 |

## Where the work goes

The canonical inline proof, Explorer sentinel and native I/O checks ran for every headless and headed configuration. The observed structural work stayed at 40 bounded inline commits per instrumented burst. There were zero repository snapshots, global reference rebuilds, full projection rebuilds, unrelated sentinel annotation or payload reads, vault discovery calls, unrelated Explorer mutations, service requests or worker starts. A projection can update a changed record incrementally even when the full-rebuild count is zero.

The table shows compact text over one 40-edit burst. DOM and measurement counts are reads or mutation records. Observer counts are live Resize/Intersection observers at the start. The final two columns average the two process-level instrumented bursts, in milliseconds. Browser layout time can occur inside script and should not be added to commit time.

| Compact condition | Peer text DOM updates | Element rect reads | Native Range reads | Projections / change subscribers | Resize / Intersection observers | Inclusive commit per edit | Browser layout per burst |
|---|---:|---:|---:|---:|---:|---:|---:|
| Flint control | 0 | 40 | 720 | 2 / 20 | 14 / 8 | 3.22 | 70.9 |
| Space alone | 0 | 40 | 720 | 2 / 19 | 15 / 8 | 2.21 | 52.9 |
| Space + minimized Flint | 40 | 40 | 720 | 3 / 21 | 26 / 16 | 4.08 | 55.6 |
| Space + visible Flint | 40 | 80 | 1440 | 3 / 21 | 26 / 16 | 4.17 | 110.0 |
| Flint, manager closed | 0 | 40 | 720 | 2 / 20 | 14 / 8 | 2.53 | 57.0 |
| 1 related Portal | 40 | 80 | 1440 | 3 / 22 | 15 / 9 | 3.83 | 85.5 |
| 5 related Portals | 200 | 240 | 4320 | 7 / 26 | 19 / 13 | 8.88 | 216.2 |
| 10 related Portals | 400 | 440 | 7920 | 12 / 31 | 24 / 18 | 15.42 | 325.1 |
| 5 unrelated Portals | 0 | 40 | 720 | 7 / 26 | 19 / 13 | 2.44 | 55.8 |
| 5 collapsed Portals | 0 | 40 | 720 | 2 / 21 | 14 / 8 | 2.41 | 55.3 |
| Hidden 5-Portal cluster | 0 | 40 | 720 | 2 / 20 | 14 / 8 | 2.30 | 50.2 |

The minimized peer received 40 text mutations and added zero native Range measurements relative to Space alone. A second exposed copy added 40 text mutations and 720 Range reads. Each of ten related Portals received the 40 edits, while the five unrelated copies received zero text mutations. Hiding or collapsing the cluster released its Portal editors. These results explain why an unchanged canonical edit path can coexist with a longer handler or frame interval.

The separate two-paper stack probe sampled the first 100 native Range reads. They came through the standoff renderer’s range-fragment measurement for annotation rendering. The sampled element rectangle reads came from the same renderer’s measurement pass. Each visible occurrence has its own wrapping and geometry. The renderer already shares fragments for repeated requests within one occurrence’s measurement pass. A cross-occurrence cache keyed only by source ID would produce incorrect lines at different widths or scales. The shared range cache counter and the instrumented browser-native Range counter measure different paths. [Sampled callers](docs/qualification/shared-occurrences/geometry-stacks.json) · [Standoff renderer](src/rendering/standoff-editor-view.tsx)

With the manager closed, ordinary Flint retained the same structural and geometry counts as the feature-disabled control. The expanded closed-manager processes had warm next-frame p95s of 33.2 and 215.6 ms under the harness’s per-process percentile convention. The corresponding disabled controls were 41.6 and 24.9 ms. These observations leave a dormant-feature latency effect unresolved. A larger alternating headed comparison would distinguish a repeatable effect from scheduling variation before setting a tight latency budget.

The raw file includes inclusive canonical call time. In compact mode the resident-text commit handles the edit. The expanded fallback can enter both a resident-path check and a conventional commit. Synchronous notification of projections and downstream reactive work falls inside these intervals. Subtracting them from handler time would not yield an isolated cost for repository validation. The DOM, geometry and layout counters give separate evidence about which work follows an additional visible occurrence. [Canonical commit paths](src/block-tree/repository.ts) · [Incremental projection updates](src/block-tree/projection.ts)

## Lifecycle policy and safeguards

| Occurrence | Current behaviour | Recommended policy |
|---|---|---|
| Active editor | Owns native input, caret, composition and selection. | Keep the active mount and its input owner pinned through provisional input, gestures, pending focus transfer and reveals. |
| Visible passive paper or Portal | Remains live when it loses focus. An edit to the same source updates the visible text and its local annotation geometry. | Keep its text current. Measure only invalidated geometry in its coordinate frame. Focus alone cannot establish invisibility. |
| Inactive tab or minimized Flint | Host activity suppresses visible geometry work. The projection and native editor DOM stay live. Existing callers can read current text through the retained mount. | Seek review for releasing or suspending its presentation subscriptions while preserving the source, logical selection, reading anchor and restore generation. |
| Hidden cluster or collapsed Portal | The child-rooted editor and private projection are released. Reopening resolves the durable selector against the current source. | Continue using this release boundary. Retain dirty canonical state through the existing document service. |
| Offscreen paper or overlapping window | Virtual rows limit distant paragraph outlets. Window visibility is a desktop state. A raised window can overlap another that still reports visible. | Keep explicit hide/minimize distinct from arbitrary visual occlusion. Require two-dimensional occurrence culling for Phase 2B. |

The current retained-tab contract explicitly tests that the DOM and mount identity survive tab switches and that a hidden mount immediately reflects an external edit. Releasing all hidden outlets would change that contract for tab transfers, logical selection, native capture and pending reveals. The investigation leaves that architectural decision for review. No change to the typing renderer or its activation policy was used to obtain these measurements. [Retained-tab tests](src/application/document-sessions.test.tsx) · [Position and selection restoration](src/application/document-host-presentations.ts) · [Window composition and interaction guards](src/application/window-lifecycle.ts)

The collapse/expand probe started with 2 sessions, 3 projections, 22 change subscribers and 310 JavaScript event listeners. On the fourth collapse it measured 1 sessions, 2 projections, 21 change subscribers and 307 JavaScript event listeners. On re-expansion it measured 2 sessions, 3 projections, 22 change subscribers and 310 JavaScript event listeners. Counts were read after garbage collection outside the typing bursts. Each released session rejected its old activity ticket and its mount disappeared. Editing while collapsed appeared on re-expansion. Deleting the collapsed target produced an unavailable panel, and Undo restored its live projection. The separate source-close test exercised IME, manual source Save and the final dirty-resource exit guard. [Lifecycle counters](docs/qualification/shared-occurrences/lifetimes.json) · [Source-close qualification](PORTAL_PHASE_1A_IMPLEMENTATION_REPORT.md)

## Distant reveal

A separate headed, default-GPU run traversed the first and last paragraphs of a 128-paragraph virtual paper at four scales. Each check required the target in the viewport and the caret at character 17. The instrumentation separated canonical target lookup, synchronous initiation of the virtual request, first mount registration, completion of the two-pass virtual reveal, focus/selection dispatch and subsequent animation frames. Browser style/layout counters cover the reveal interval. [Headed measurements](docs/qualification/shared-occurrences/headed-reveal.json) · [Reveal qualifier](scripts/qualify-scrollspace.mjs)

| Scale | Target lookup | Initial request | First mount | Reveal ready | Focus dispatch | Total | Native Range reads | Browser layout | Style recalculation |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.50× | 0.00 | 43.2 | 23.9 | 768.4 | 57.8 | 913.4 | 684 | 39.1 | 428.3 |
| 1.00× | 0.10 | 41.7 | 22.5 | 304.1 | 65.3 | 470.1 | 488 | 19.9 | 210.5 |
| 1.25× | 0.10 | 44.2 | 24.8 | 279.3 | 51.1 | 406.0 | 432 | 15.6 | 177.5 |
| 2.00× | 0.10 | 35.1 | 19.0 | 235.2 | 48.2 | 355.7 | 360 | 14.4 | 152.8 |

Times are milliseconds. First mount, reveal ready and total are elapsed milestones from the start, while focus dispatch and browser layout are durations. Initial request includes the virtual index lookup and the first scroll request through to the first yield. All four targets started unmounted. The longest stage followed initial mount registration and preceded the virtual reveal’s completion. It includes row rendering, browser layout and frame waits. Style recalculation took 153–428 ms per reveal in this run, compared with 14–39 ms in browser layout. Reaching the target caret took 356–913 ms. This makes style invalidation during row mounting a stronger profiling lead than target lookup. Actual native Range reads include direct annotation geometry outside the shared range cache. The asynchronous ensure and focus path also schedules another renderer check. These measurements cannot assign the entire post-mount interval to one subsystem.

The virtual flow uses an indexed lookup, pins the requested row, calls the virtualizer to scroll, allows browser layout, then adjusts the scroll a second time with measured sizes. Mount registration alone cannot prove final visibility or a stable caret. A bounded next experiment is to omit the second corrective scroll only when the current generation, measured row bounds and requested anchor already satisfy the reveal. Its acceptance test must include corrected estimates, wrap and zoom changes, target deletion, superseded requests and the final caret. [Virtual row renderer](src/rendering/virtual-text-flow.tsx) · [Navigation and focus](src/runtime/reveal-match.ts)

## Phase 2B decision

Proceed to architectural review of hidden presentation lifetime and an isolated two-dimensional culling prototype. Require a fresh normal-entry benchmark of one visible source with 1, 10 and 100 distant occurrences before releasing multiple independently editable Space surfaces. Include activation during IME, native selection gestures, source closure, source Save, deleted targets and stale reveal callbacks. Compare a physically displayed passive copy against a released copy and measure both warm editing and first activation. This milestone supplies the current implementation’s baseline for that decision.
