# Scrollspace Phase 2B implementation report

A Space can now open on an empty desktop, gather several native Documents from a vault, and save their arrangement in its own `.scroll` file. Newly added papers unfurl on the common dotted surface. Scrolling the Space takes the reader through a long paper. **Constrain** gives just that occurrence a finite height and its own scrollbar. The same Document can appear in both forms at once.

## Working with a populated Space

Use **New Space** for an empty arrangement, **New Space from Document** for an initial paper, or **Open Space** for an existing file. The Resource Explorer lists native Documents. Dragging a verified entry places a paper at the drop point in world coordinates. Its alternative actions add a scroll or resource card, reveal an existing occurrence, or open the source in Flint. Discovery and admission check vault membership and identity. Moving a native file and its companion preserves the reference. An unavailable source keeps its place and offers a retry.

The paper handle and Inspector act on the selected occurrence. Authors can move it, change width and stacking, constrain and resize its height, unfurl it, transform it into a card, assign the principal role, or remove it. A card displays source identity, availability and dirty state without mounting a text editor. Unfurling a card keeps its occurrence ID and position. Constraining a paper while reading its middle transfers the reading offset to its local scrollport. Open in Flint and Switch to Flint use the active source and the existing application lifecycle.

| Running application | What the capture shows |
|---|---|
| ![Two unfurled documents](docs/qualification/scrollspace-2b/01-unfurled.png) | Two complete, independently positioned papers on one drafting surface. |
| ![Long document](docs/qualification/scrollspace-2b/02-shared-camera.png) | Reading the middle of a long Document using the shared camera. |
| ![Constrained paper](docs/qualification/scrollspace-2b/03-constrained.png) | A finite, internally scrolling occurrence alongside an unfurled paper. |
| ![Card beside scrolls](docs/qualification/scrollspace-2b/04-card.png) | A resource card before conversion. |
| ![Unfurled card](docs/qualification/scrollspace-2b/05-card-unfurled.png) | The same occurrence after **Unfurl Document**. |
| ![Reopened Space](docs/qualification/scrollspace-2b/06-reopened.png) | The arrangement after opening the saved file in a fresh browser page. |

## File ownership, history and migration

Version 2 has a resource table keyed by reference, an occurrence table with distinct IDs, and an optional principal occurrence. Many occurrences may reference one canonical Document. Each records signed position, width, stacking order and representation. Only a constrained scroll persists its authored height. Natural height, measured layout, camera, focus, selection and editor mounts stay outside the file. The decoder rejects unsupported fields, ambiguous identities and invalid references or geometry. The default-enabled `populatedSpaces` flag selects the new application surface. [Manifest codec](src/features/scrollspace/manifest.ts) · [Space session](src/features/scrollspace/resource.ts)

Opening a v1 file preserves the paper and its arrangement and interprets it as unfurled. Its original bytes remain intact until explicit Save. The compare-and-swap baseline is the original file hash, including during migration. Spatial Undo changes the manifest. Text Undo uses canonical Document history. Neither navigation nor purely spatial edits write source bytes.

**Save Space** publishes the arrangement. **Save Source Document** saves the active occurrence’s source to its native binding. **Save All Sources** deduplicates dirty source identities. **Save All** also publishes the arrangement and reports each result, including a source save that succeeded before an arrangement conflict. Closing the last occurrence releases presentation work while a dirty source remains recoverable. There is no background Document save. [Save coordination and application lifecycle](src/features/scrollspace/application.tsx) · [Browser interaction results](docs/qualification/scrollspace-2b/interactions.json) · [Cold launch and dirty-source retention](docs/qualification/scrollspace-2b/independence.json)

## Rendering and work during typing

The shared camera computes a signed world viewport. Surface bounds intersecting it and its overscan enter presentation. Native focus, composition, gestures and pending reveals can pin a surface. A generation check guards asynchronous focus restoration. Each live paper has its own projection, editor mounts and input ownership over the canonical source. Moving around the Space releases distant presentations. The current implementation visits authored bounds on a visibility pass. Camera movement in a much larger arrangement can therefore cost more, even when typing cost stays bounded. [Populated renderer](src/features/scrollspace/populated.tsx)

An unfurled virtual text flow reads the common scrollport and its paper origin in the same coordinate system. A constrained flow reads its local scrollport. The virtualizer starts from the current native offset. ResizeObserver reports the mounted paper’s natural extent, including changes from wrapping and structural edits. Released papers retain measured bounds for this session. A cold paper initially uses an estimate, so a first fit of an unseen long Document can change after measurement. Natural heights are derived and never dirty the Space. [Virtual flow](src/rendering/virtual-text-flow.tsx)

At editing zoom the policy prefers the active paper and admits up to two live papers with a target of 32 mounted text editors between them. Cold papers initially cost an estimated eight editors. The renderer updates that estimate when editors mount or release. Leaving a paper also releases its former typing window after focus, gesture and composition checks. Input pins and the active paper take precedence over the target. Specialized content or a first measurement can exceed it. At zoom below 50%, unpinned papers use a lightweight presentation with **Return to Editing**. A previously sampled paper can display an overview drawing. A cold paper has an identity and footprint until activated. This limits visual fidelity for an unseen paper or after another occurrence edits a previously captured overview.

Distant reveal now omits corrective scrolling when the measured target row is already mounted entirely inside the port. A pending navigation still checks occurrence identity before restoring the caret. A distant unmeasured row can still incur virtual row creation, browser style resolution and measurement. Priority mounting and postponing additional geometry work need a trace that separates mounting time from corrective scrolling.

## Production measurements

The qualification harness opens actual saved Spaces against a temporary native vault. It compares 1, 10 and 100 occurrences of a repeated source with 1, 10 and 100 distinct sources. Each run directs 40 alternating insert/delete events through the active editor. Counters bracket the input burst. Separate navigation samples alternate camera locations and collect heap after forced GC. Browser frame intervals include scheduling and machine load. [Qualification harness](scripts/qualify-populated-space.mjs) · [Raw measurements](docs/qualification/scrollspace-2b/production-culling.json)

| Sources | Occurrences | Admitted Documents / projections / editors | Handler median / p95 (ms) | Frame median / p95 (ms) | Post-navigation heap range (MiB) |
|---|---:|---|---:|---:|---:|
| Repeated | 1 | 1 / 2 / 8 | 1.0 / 1.7 | 16.7 / 18.4 | Single location |
| Repeated | 10 | 1 / 2 / 8 | 1.0 / 1.3 | 16.7 / 17.2 | 16.8–17.0 |
| Repeated | 100 | 1 / 2 / 8 | 1.0 / 1.2 | 16.7 / 17.5 | 15.5–16.1 |
| Distinct | 1 | 1 / 2 / 8 | 0.9 / 1.2 | 16.7 / 17.4 | Single location |
| Distinct | 10 | 1 / 2 / 8 | 1.0 / 1.5 | 16.6 / 17.5 | 20.1–21.0 |
| Distinct | 100 | 1 / 2 / 8 | 1.0 / 1.3 | 16.7 / 17.3 | 20.2–21.2 |

All six typing bursts began with one Space session, 18 repository change subscriptions, 15 ResizeObservers, eight IntersectionObservers and three MutationObservers. Each recorded 120 native Range reads and 120 mutation records inside the active paper, zero requests, zero repository snapshots and zero additional surface visibility passes. Forty edits restored the original text. Four forced-GC navigation samples per multiple-occurrence case give a short-term retention range. Longer navigation through many unique sources is still needed to bound canonical-resource retention.

A dense test opened 12 overlapping letter occurrences and mounted two live papers with 16 editors. It requested three activations in succession, removed the middle target during its pending reveal, and verified native focus ended on the last paper. [Dense-layout results](docs/qualification/scrollspace-2b/dense.json)

The shared camera reached both ends of a 128-paragraph paper. Widening it from 430 to 670 world units reduced its derived flow height from 8563 to 8263. The unfurled paper had visible overflow. [Geometry results](docs/qualification/scrollspace-2b/geometry.json)

Further browser interactions covered signed horizontal and vertical release, natural height growth and shrink on Undo, mixed presentation modes over one source, local scrolling in the constrained paper, explicit overview return, identity after relocation, and a partial Save All failure. The two-source and repeated-source checks complement the distant matrix, which intentionally has a single paper at the typing position.

The real Flint typing harness in its independent-Space condition used a 1,000-file vault. On the final sequential repeat, synchronous handler median / p95 was **1.1 / 2.1 ms** on the single-paper renderer and **1.2 / 2.9 ms** on the populated renderer. Warm repeats measured 1.1 / 1.4 ms and 1.1 / 1.3 ms respectively. Both recorded zero snapshots, file-status reads and vault rows read during typing. An earlier pair run under competing qualification load measured 2.1 / 3.8 ms and 3.0 / 6.7 ms. The distant-count matrix supports bounded work as the Space grows. Timing varies with the machine and these samples do not establish physical input latency. [Both paired runs](docs/qualification/scrollspace-2b/paired-typing.json)

Run the production fixture with Chrome and Playwright Core available. Set `PLAYWRIGHT_MODULE` to the module path if it is installed outside the project.

```sh
SPACE_LIFECYCLE_PROOF=populated BENCHMARK_OUTPUT=/tmp/scrollspace-2b node scripts/qualify-persistent-space.mjs
```

## Regression results and next milestone

Both TypeScript projects and the production client/server build passed. The expanded focused run passed all 90 tests across nine suites covering the Space codec/session, Portal model/context, Flint lifecycle, native workspace store, workspace opening, compact toolbar, structural performance and grapheme boundaries. The repository-wide run started during implementation and finished with **4,227 passed, 79 failed and 22 skipped**, plus one unhandled drop-handler exception. Its failures include four cases that subsequently passed in the focused run. Of the seven documented baseline failures, the Flint synchronous projection-disposal case now passes and the other six still fail. A separate isolated checkout of the starting commit reproduced eight additional failing assertions across Backlinks, presentation switching, native admission and Block history. Other full-suite failures have unestablished provenance. Exact identifiers, commands, affected areas and proposed investigations are in the [regression record](docs/qualification/scrollspace-2b/regressions.json).

The browser evidence uses native file storage. SQLite end-to-end integration and sustained physical-platform IME testing remain open. Headless composition exercises lifecycle pins but cannot establish candidate-window positioning or latency on a physical keyboard. The next milestone should qualify dense visible layouts with mixed Document types, profile the single-paper timing difference under controlled load, and exercise physical IME across surface switches before raising the live editor budget. [Architecture and longer-term roadmap](SCROLLSPACE_PHASE_2_ARCHITECTURAL_INVESTIGATION.md)
