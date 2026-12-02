# Scrollspace Phase 3 — Spatial Marginalia

1 December 2026 · Mutable OS

**A passage in Scrollspace can now have a writable margin note that also appears in its owning Semantic Drawer.** Select text in a paper, open its context menu and choose **Attach Sticky Note**. The note opens beside the passage with the caret ready. To place an existing note, open its context menu in the Drawer and choose **Show as Sticky Note**. The browser qualification followed one canonical note through two Spaces, a Drawer, a save/reopen and an edit in Flint while its spatial editor was absent. [Interaction evidence](docs/qualification/spatial-marginalia/interactions.json) · [Lifecycle evidence](docs/qualification/spatial-marginalia/lifecycle.json)

**The separate Phase 2B deliverable is available for review.** It records naturally growing unfurled Documents, production culling and independently saved Spaces and sources. The accepted Block, Passage and Section Portal implementations retain their distinct addressing and editing rules. [Phase 2B — The Populated Space](SCROLLSPACE_PHASE_2B_IMPLEMENTATION_REPORT.md) · [Portal Phase 2](PORTAL_PHASE_2_IMPLEMENTATION_REPORT.md)

![Three muted paper notes beside the unfurled Michelangelo letter](docs/qualification/spatial-marginalia/01-coloured-notes.png)

## One note, two authored owners

| Action or data | Owner and recovery |
|---|---|
| Note identity, text, owned paragraphs and standoff properties | The canonical note is a Liminal standoff paragraph in an owned Drawer. The native Document resource ID and note ID resolve it across applications. The source supplies history, dirty state and the opened filename. |
| Passage associations | The source owns the Liminal annotation, stable segment ID and passage group. Replacement uses the persistent passage endpoint rule also used by Portals. Deleting the whole target retires that association. Selecting another passage on the owning Page explicitly associates it with the surviving note. |
| Position, dimensions, colour, continuation, stacking, preferred paper/passage and connection visibility | The occurrence has its own ID and history in the Space. Removing it drops a spatial reference. The authored note and other placements survive. |
| Active leaf, selection, measured bounds and camera | These are transient. In-session leaf restoration uses a logical block identity. Reopening the file derives layout at the current intrinsic width and font metrics. |

A Space with its first sticky note uses schema version 3. It persists the Document resource reference, scoped note ID and presentation settings. Earlier versions open through the existing migration path. New empty Spaces still use version 2. A missing preferred paper can be replaced by another occurrence of the same resource. Resolving content requires a unique owned Drawer note in that resource. The resolver excludes nested Documents and external placements. The default-enabled feature flag is **spatialMarginalia**. Note authoring also uses the existing Liminal feature. [Space codec](src/features/scrollspace/manifest.ts) · [Note resolution](src/features/scrollspace/note-context.ts) · [Configuration](src/configuration.ts)

## Creation, Save and Undo

**Attach Sticky Note** captures canonical ranges and rechecks grapheme boundaries and source validity before creation. It uses Liminal's existing command to add a note to Right notes, creating the first Page when needed. If placement fails after source creation, the note stays in its Drawer and **Show as Sticky Note** retries placement. An existing unanchored Drawer note can start as a fixed occurrence. From ordinary Flint the command needs one eligible open Space for that source. Opening the Drawer in the intended Space makes the destination explicit. [Context actions](src/features/scrollspace/note-context.ts) · [Liminal commands](src/features/liminal/commands.ts)

**Save Source Document** writes the native file. **Save Space** writes the arrangement. **Save All** invokes the independent save paths. Note input uses source Undo/Redo. The arrangement toolbar reverses spatial changes. Native source permissions govern editing. The browser saved and reopened a sage reversible note, moved it, saved its Space and compared the source bytes for exact equality. It exercised canonical clipboard Undo/Redo and spatial move Undo/Redo. Releasing an occurrence preserves an admitted dirty source. [Application save routing](src/features/scrollspace/application.tsx) · [Space history](src/features/scrollspace/resource.ts)

## Placement and visual connection

Initial placement chooses an adjoining margin with a 28-unit world-space gutter and advances the new note past intersecting notes in that margin. **Follow passage** applies the paper's movement and the measured vertical displacement of the source marker. Dragging the note or moving its grip with an arrow key selects **Fixed on Space**. The inspector can switch back to following. While the source marker is unmounted, the follow calculation uses its last measured position for the session or the stored baseline. [Placement and controls](src/features/scrollspace/populated.tsx)

The paper palette is butter, sage, rose, sky and lilac. A dotted connector uses the Folio thread curve between the paper edge and the existing Liminal marker. A note can retain several associations. Its occurrence prefers one passage and draws one mounted endpoint. Hover or focus emphasises the association through the editor's temporary SVG range decorations. The connector passes pointer input through to the text. **Linked passage** or **Reveal passage** activates the source and selects the resolved range. **Associate…** starts recovery. The browser deleted the original target, relinked it and checked the replacement selection at boundaries 1–4. [Connection renderer](src/features/scrollspace/sticky-association.tsx) · [Liminal anchors](src/features/liminal/anchors.ts)

| Passage connection | Same note in its Drawer and on the desk |
|---|---|
| ![A margin note and its source marker](docs/qualification/spatial-marginalia/02-passage-connection.png) | ![The same note after edits through the Drawer and the margin](docs/qualification/spatial-marginalia/03-drawer-and-space.png) |

## Finite paper and lifecycle

Cascading leaves and front/reverse leaves ship for supported whole paragraphs. Five authored paragraphs in the fixture occupied four writing faces. An oversized paragraph or unsupported structure opens in one unfurled native editor. Continuous editable paragraph fragmentation remains a research item. [Finite paper report and leaf screenshots](FINITE_NOTE_SURFACES_AND_PAGINATION_REPORT.md)

At editing zoom, Scrollspace admits up to four visible note occurrences alongside its existing paper budget, with priority for focus, gestures, pending reveal and composition. Each admitted note projects the note subtree. A distant occurrence releases its mounts, projection, observers and connection work. Below 50% zoom, an unpinned note becomes a lightweight coloured surface. The browser moved away and back three times in each multiple-occurrence fixture. It also committed provisional text after panning, released the occurrence, edited the note in ordinary Flint and revealed the updated text in Scrollspace. [Lifecycle run](docs/qualification/spatial-marginalia/lifecycle.json)

![An unfurled letter, three margin notes and an independent resource card](docs/qualification/spatial-marginalia/07-populated.png)

## Bounded typing and regression qualification

The browser opened an isolated native copy of a Michelangelo letter. One paper and one five-paragraph note were visible. The 10- and 100-occurrence arrangements placed the remaining 9 and 99 copies far outside the viewport. The counts cover the running fixture. Each condition executed 40 alternating insert/delete events in the source and 40 in the note. All six sequences restored their original text. [Work counts and individual timings](docs/qualification/spatial-marginalia/typing-matrix.json)

| Total note occurrences | Mounted text editors | Projections | Change subscribers | Active resize / intersection / mutation observers | Extra visibility passes | Measured note rows during typing |
|---:|---:|---:|---:|---|---:|---:|
| 1 | 20 | 3 | 19 | 31 / 20 / 3 | 0 | 0 |
| 10 | 20 | 3 | 19 | 31 / 20 / 3 | 0 | 0 |
| 100 | 20 | 3 | 19 | 31 / 20 / 3 | 0 | 0 |

Each sequence recorded zero repository snapshots and zero fetches. A separate run of the Flint typing benchmark used the independent-Space condition with 1,000 vault rows. Before/after synchronous handler p95 was 2.3/2.4 ms on the first pass and 1.5/2.2 ms warm. Both revisions recorded zero snapshots, status reads, vault-row visits and service requests. The higher warm p95 is worth recording. One pair of headless runs cannot establish a user-visible latency difference. [Paired timings and counters](docs/qualification/spatial-marginalia/paired-typing.json)

The focused run passed **197 tests in 12 suites** covering Liminal, spatial notes, the Space codec/session, workspace persistence, Portal model and context, Folio threads, Spreads, Reversible Blocks, clipboard handling and bounded structural editing. Both TypeScript projects and the production client/server build passed. Browser testing exposed two interaction faults. A menu click could start a camera pan, and a keyboard move could target the principal paper. Both were fixed. The qualification clicks the actual menu button and checks that moving the note preserves the complete principal-paper record. [Browser test](scripts/qualify-spatial-notes.mjs) · [Spatial model tests](src/features/scrollspace/sticky.test.ts)

The earlier repository-wide record remains **4,227 passed, 79 failed, 22 skipped and one unhandled drop-handler exception**. This milestone ran focused checks under the agreed scope. [Existing regression debt](docs/qualification/scrollspace-2b/regressions.json)

## Limits and next milestones

- The occurrence budget bounds the number of live note surfaces. One large unfurled note can still mount many authored blocks. Camera movement checks authored bounds for visibility. The measured typing path avoided that pass.
- A missing or ambiguous canonical note leaves a spatial placeholder. A read-only source can supply a projection. The native read-only gate is shared with source admission. This Phase 3 browser fixture exercised a writable native file.
- The input evidence is desktop Chromium with an event clipboard and simulated IME. Physical IME, touch selection and continuous cross-face paragraph editing need separate qualification.
- The roadmap continues with **4 Tethers**, **5 Scroll Splicing**, **6 Orthogonal strand growth**, **7 Trails and Traversals**, and **8 Semantic Cartography**. Standoff Transformation Semantics remains a prerequisite for canonical recomposition. [Roadmap](SCROLLSPACE_PHASE_2_ARCHITECTURAL_INVESTIGATION.md)

To repeat the browser qualification, run **node scripts/qualify-persistent-space.mjs** with **SPACE_LIFECYCLE_PROOF=marginalia** and **BENCHMARK_OUTPUT=/tmp/spatial-marginalia**. The runner uses Chrome and Playwright Core. **PLAYWRIGHT_MODULE** can point to a local installation. The native vault is temporary.
