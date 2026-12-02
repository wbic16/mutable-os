# Scrollspace Phase 4 Tethers

A Scrollspace author can now connect a passage in a letter to another paper, a resource card, a block or a sticky note. Choose **Create Tether from Here** in the passage menu, navigate to the destination and choose its endpoint. The **Tether** toolbar button starts the same workflow with neither endpoint selected. Escape cancels. A new connection opens in **Tethers** for optional labelling and styling. The `spatialTethers` feature flag defaults on. [Browser interaction record](docs/qualification/tethers/interactions.json)

![A labelled orthogonal Tether from a letter passage to a resource card, alongside a Liminal note association](docs/qualification/tethers/labelled-tether.png)

The original brief and its continuation cover Sections 1–34 and end with **END OF PHASE 4 IMPLEMENTATION BRIEF**. This report includes the additional cross-Document authoring, geometry and performance qualification. [Adaptive Document margins](ADAPTIVE_DOCUMENT_MARGINS_REPORT.md)

## What gets saved

| Author action | Owner and effect |
| --- | --- |
| Connect, relink, label, style, change a binding, change per-Tether visibility or delete | The Space owns the record. Save Space writes its opened .scroll file. Arrangement Undo and Redo preserve the Tether identity. |
| Connect to a new precise passage | Confirmation creates a source-owned durable anchor. The source shows an unsaved change. Save Source Document or Save All Sources writes that Document. An exact existing anchor can be reused, including in a read-only source. |
| Edit anchored text | The normal Document edit and canonical Undo operate on the source. All occurrences use the current anchor. |
| Move the pointer, select an endpoint provisionally, cancel, inspect, hover, or toggle a connection layer | Session presentation. Opening a Space also leaves its saved bytes alone. |
| Delete a Tether | The Space removes its edge. The source anchor, note and surfaces remain available to their other consumers. |

A Tether first upgrades an arrangement to schema version 4. Versions 1, 2 and 3 remain readable. Validation checks identifiers, both binding shapes, label and position, finite numeric style limits, the font list, colours, routes and markers. Dangling references remain valid manifest data. The native store now enforces the same 4 MiB serialized size limit on Save and Open. A 1,000-Tether fixture exposed the previous mismatch between those routes. Creating an informal connection writes through the Space and passage-anchor services. No entity, Claim or Relationship writer participates. [Schema and validation](src/features/scrollspace/tethers.ts) · [Space codec](src/features/scrollspace/manifest.ts) · [Store](server/workspace-store.ts)

Each saved edge contains a stable ID, endpoints A and B, plain label text (empty is valid), a fractional label position, style and visibility. The creation tool commits both endpoints in a single Space history entry. Spatial Undo leaves a newly created source anchor available, including for other consumers. Anchors have no automatic garbage collection. Anchor creation and the arrangement command have independent histories and saves. The tool rechecks identity and revision at confirmation. If the source changes during selection, the author can select the passage again. If the arrangement operation fails after a source anchor was created, that valid anchor remains available for a retry. Save Space was checked against the actual source file before a separate source Save. [Confirmation](src/features/scrollspace/tether-context.ts) · [Save and recovery evidence](docs/qualification/tethers/interactions.json)

## Following a target

A surface handle binds a specific occurrence. A paragraph gesture binds the canonical block, and a precise single-paragraph selection binds a persistent passage with a preferred occurrence. The inspector exposes the binding, display preference and **Relink**. A logical Document or owned note can have more than one display. A passage captured on a sticky retains its owned-note identity so a second occurrence of that note can display it. The resolver honours a valid preference, then a unique visible candidate. Ambiguity requires an author choice. A missing occurrence retains its occurrence identity through deletion and spatial Undo. [Resolution model](src/features/scrollspace/tether-geometry.ts) · [Ambiguity and compatibility tests](src/features/scrollspace/tethers.test.ts)

The source-owned anchor uses the Passage Portal address and its linked definition. Local offsets are resolved from the current segment. The browser exercised insertion before and within the range, partial replacement, endpoint correction, full deletion and canonical Undo/Redo. Moving a paragraph or splitting before the range preserved the selection. A split across the range, a duplicate live segment, or a deleted segment produced a recovery state. After a native vault relocation and cold reopen, Reveal selected the original four cells in the renamed letter. These checks also exposed and corrected a resident-cell endpoint replacement that disagreed with canonical range mapping. [Edit and ambiguity checks](docs/qualification/tethers/interactions.json) · [Relocation](docs/qualification/tethers/relocation.json) · [Resident-cell parity tests](src/block-tree/resident-cells.test.ts)

Whole-surface endpoints follow card and paper transformations. A passage on a card stays a passage and the inspector offers the unfurl route. The inspector distinguishes an offscreen surface, an unmounted editor, a constrained scrollport hiding a passage, another note face, and a missing or ambiguous target. **Reveal** navigates, mounts on demand and selects the passage. The browser turned away from an anchored sticky-note leaf and returned to its exact selection. In a separate check the author connected two distant materials after the first editor had been culled. [Finite note faces](docs/qualification/tethers/finite-note.json) · [Distant creation](docs/qualification/tethers/navigation.json)

## Drawing and editing a connection

The inspector supports straight, curved and orthogonal routes, solid or dashed strokes, width, colour and an optional terminal dot or arrow. Labels are plain text. Font family, size, colour, alignment and position along the path are editable. Horizontal labels use SVG arc length, which places them consistently across curves and elbows. An SVG textPath could follow a curve, but leftward paths would need an orientation policy and elbows would need spacing and legibility rules. Horizontal text is the qualified presentation for this phase. [Inspector and world-space SVG](src/features/scrollspace/tether-desk.tsx)

| Existing consumer | Reused capability and boundary |
| --- | --- |
| Folio | Bézier construction and rectangle clipping apply to multiple connection types. Folio resolves correspondence between occurrences. A Tether resolves one intended display per endpoint. |
| Ghosts and Semantic Drawers | Their temporary, locally clipped connections follow a marker and a visible Drawer entry. They retain their existing lifecycle and preferences. |
| Spatial Marginalia | Its occurrence-local SVG follows a canonical note association and can position a sticky relative to that passage. It keeps its original owner and independent visibility. |
| Tethers | An SVG in the Space field applies camera transforms to provisional and saved connections. The inspector can select an edge even when a path cannot be drawn. |

Visible links to the same endpoint share its geometry. Each frame shares element measurements across pending endpoints and publishes changed SVG positions after those reads. The world layer uses a six-pixel, non-scaling stroke for pointer selection. The inspector provides keyboard selection and endpoint commands. Hover and inspector selection emphasise endpoints using the existing editor range-decoration service and surface outlines. **Connections** independently controls spatial Liminal associations and authored Tethers for the session. **Show this Tether** is a saved property of the individual edge. [Folio geometry](src/features/folio/threads.ts) · [Drawer clipping](src/features/semantic-drawers/thread-layer.tsx) · [Ghost Drawer](src/features/ghosts/drawer.tsx) · [Sticky associations](src/features/scrollspace/sticky-association.tsx)

## Geometry and invalidation

A visible passage has two coordinate systems. Its wrapped text fragments are cached relative to its paper. The drawing layer projects those fragments through the paper's current position, common world origin and viewport. A pan or common zoom can then move the endpoint with the text. As a fragment crosses a clipping boundary the layer can choose a different visible fragment. Translating a paper changes its incident paths. Moving an unrelated paper leaves those paths intact. [Endpoint geometry and clipping](src/features/scrollspace/tether-geometry.ts)

The cache belongs to the mounted occurrence and its current projected block. It uses retained editor range geometry and observes the relevant text flow, paper and content. Changes to the target revision, range, paper width, font layout, constrained scroll position or note face schedule a frame. Endpoints in that frame share element bounds and publish their results together. Multiple edges can share one endpoint. Culling releases measurement callbacks and observers. Source resolution runs again on structural or anchor-membership changes. Ordinary offset rebasing reads the affected target's local range. [Geometry implementation](src/features/scrollspace/tether-geometry.ts) · [Range cache](src/runtime/measurements.ts)

An occurrence-to-Tether index supplies the drawing layer with the edges incident on visible papers. A selected edge remains accessible in the inspector when either endpoint is unavailable. At overview zoom, ordinary labels disappear and the selected or hovered label can still be shown. Return to Editing restores normal label density. A browser check compared authored records across that round trip. [Drawing layer](src/features/scrollspace/tether-desk.tsx) · [Overview and contact checks](scripts/qualify-tether-review.mjs)

## Functional qualification

The browser opened complete Bologna and Florence letters in a disposable native vault, created two sticky notes and authored nine connections using the toolbar and passage menus. The harness placed the fixture papers and exercised the production controls for creation, selection, authoring and Save. [Cross-Document acceptance record](docs/qualification/tethers/acceptance.json)

| Workflow | Browser result |
| --- | --- |
| Surface and passage authoring | Connected two scrolls, a scroll and a card, a sticky and a scroll, two stickies, and a sticky and a resource. Authored ranges within one letter and across letters, plus passage-to-sticky and block-to-passage links. Several labelled and unlabelled edges shared a paper. |
| Choosing a manifestation | A resource card unfurled as a second occurrence of the Florence source. Keyboard Reveal returned focus and the exact five selected cells to the intended occurrence in each letter. |
| Persistence and history | All nine IDs, endpoint records, labels, styles and visibility settings reopened intact. Removing a bound occurrence and reopening again preserved the edge and exposed **Relink**. Spatial edits left both source files byte-identical. Arrangement Undo and Redo changed the canonical revision by zero. Independently saving the source Documents persisted their new anchor IDs. |
| Source permissions and semantics | A read-only native Document store reused an exact saved anchor and refused a fresh passage anchor. The writable Space could still save. A live SQLite vault recorded zero Claim and Relationship rows before and after authoring, zero semantic write requests and zero semantic change notifications. |
| Editing and navigation | The browser exercised cancellation, input protection during drawing, camera travel with the first endpoint culled, label and style edits, endpoint relinking, deletion, Undo and Redo. It also exercised constrain/unfurl, note-face changes, source relocation, text and structural edits, and recovery of an unavailable anchor. |

A separate check measured each end of the cross-Document SVG against native text-range rectangles. Both ends touched the intended ranges in all seven states, including after font reflow, a width change, pan, zoom, margin expansion and return from overview. [Endpoint coordinates and errors](docs/qualification/tethers/endpoint-contact.json) · [Editing and history](docs/qualification/tethers/interactions.json) · [Culled first endpoint](docs/qualification/tethers/navigation.json)

## Performance qualification

The comparison held the papers and source text fixed. It began with one visible connection in the smallest Space and five in the other two. Adding 90 distant edges between the 10- and 100-Tether fixtures added no live editors, projections, change subscriptions or geometry observers. All three started with 14 mounted text editors, five projections, 23 change subscribers and 35 Resize, 14 Intersection and four Mutation observers. Each returned to its starting census after four create/delete cycles. [Complete counters and distributions](docs/qualification/tethers/performance-matrix.json)

Each typing sample used 24 alternating insert/delete inputs in an actual editor and restored its starting text. Times are milliseconds. The evidence includes median, p95 and maximum for the synchronous handler and time to the next animation frame.

| Saved | Initially visible / distant | Unrelated handler / frame p95 | Anchored handler / frame p95 | Paths recalculated when one connected paper moved |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 / 0 | 2.5 / 18.3 | 1.5 / 18.4 | 1 |
| 10 | 5 / 5 | 2.0 / 18.2 | 1.5 / 17.7 | 4 |
| 100 | 5 / 95 | 2.1 / 17.4 | 1.4 / 17.8 | 4 |

The following totals cover each complete operation in the 100-Tether fixture. The two browser columns count calls to both bounding-rect and client-rect APIs, including calls from the editor and the rest of the application. The Tether columns isolate local measurement passes, element reads and path calculations. DOM columns count mutations in the world field and its connection layer. Every row recorded zero repository snapshots. [Instrumentation and assertions](scripts/qualify-tether-performance.mjs)

| Operation | Browser Range / element reads | Tether measurement passes / element reads | Path calculations | Field / connection mutations |
| --- | ---: | ---: | ---: | ---: |
| Type in unrelated text | 432 / 24 | 0 / 0 | 0 | 88 / 0 |
| Type inside one passage | 96 / 144 | 24 / 48 | 24 | 155 / 72 |
| Move a connected paper | 28 / 20 | 0 / 0 | 4 | 51 / 14 |
| Move an unrelated card | 0 / 12 | 0 / 0 | 0 | 2 / 0 |
| Pan eight times | 0 / 16 | 0 / 0 | 0 | 8 / 0 |
| Zoom four times | 0 / 48 | 0 / 0 | 0 | 16 / 0 |
| Cull home papers and show distant pair | 56 / 22 | 0 / 0 | 95 | 565 / 290 |
| Reveal home papers again | 47 / 40 | 2 / 4 | 5 | 378 / 108 |
| Create and delete four connections | 367 / 110 | 0 / 0 | 4 | 441 / 104 |

The distant pair deliberately shared 95 whole-surface edges. Seeing that pair made all 95 paths drawable at once. Returning home resolved two text endpoints and drew five paths. These are costs of visible content. Space history still copies and validates authored manifest data, surface culling checks the surface inventory, and rebuilding the incidence index examines saved edges and eligible occurrences. The constant geometry counts during unrelated typing and camera movement establish bounds for those operations in this fixture. They do not establish constant-time Space edits, dense views or cold resolution. [Space history](src/features/scrollspace/resource.ts) · [Incidence index](src/features/scrollspace/tether-desk.tsx)

The earlier 1/100/1,000-edge stress fixture kept one connection visible. Forty alternating input events per fixture recorded zero Tether resolutions, Tether measurements, retained-range queries, repository snapshots, indexed source lookups, network requests and visibility passes. Each retained nine editors and three projections. [Distant-edge stress samples](docs/qualification/tethers/typing.json)

The real Flint typing harness used the independent Space condition, the same Michelangelo letter and 1,000 vault rows. Against checkout `7fa5786`, first-pass synchronous p95 was 1.9 ms in both runs. Warm synchronous p95 was 1.4 ms before and 1.3 ms after. First-pass frame p95 was 48.7 ms before and 48.5 ms after. Warm frame p95 was 67.1 ms before and 68.9 ms after. Both runs recorded zero snapshots, status reads, vault-row visits and service requests. These single headless runs measure the harness and browser scheduling. Physical display latency requires a headed measurement. [Paired Flint measurements](docs/qualification/tethers/flint-typing.json)

The focused suite passed 133 tests across 14 files, including resident history, structural work bounds, Portal resolution, Ghost connections, Folio threads, Semantic Drawer interactions, Liminal behaviour, Space validation and storage. TypeScript and the production client/server build passed. The existing bounded Portal and Spatial Marginalia browser qualifications also passed. General regression stabilisation remains deferred under the accepted debt record. [Bounded Portal workflow](PORTAL_PHASE_2_IMPLEMENTATION_REPORT.md) · [Regression debt](docs/qualification/scrollspace-2b/regressions.json)

To reproduce the Phase 4 browser run with installed Chrome and Playwright Core, run the following from the repository. Set `PLAYWRIGHT_MODULE` to the installed Playwright Core module when needed. The harness uses a temporary native vault.

```sh
SPACE_LIFECYCLE_PROOF=tethers BENCHMARK_OUTPUT=/tmp/scrollspace-tethers \
  node scripts/qualify-persistent-space.mjs
```

Run the cross-Document authoring and 1/10/100 comparison with the same harness and a separate temporary output directory.

```sh
SPACE_LIFECYCLE_PROOF=tether-review BENCHMARK_OUTPUT=/tmp/scrollspace-tether-review \
  node scripts/qualify-persistent-space.mjs
```

## Application screenshots

These are captures of the running application. Several views show more than one requested behaviour.

| Brief §32 | Screenshot |
| --- | --- |
| 1. Labelled connections between unfurled Documents | [Bologna and Florence letters with shared connections](docs/qualification/tethers/surface-routes.png) |
| 2. Selected passages across Documents | [Hovered connection with both passages emphasised](docs/qualification/tethers/passages-across-documents.png) |
| 3. Sticky note linked to its source material | [Supporting resource card and note](docs/qualification/tethers/sticky-resource.png) |
| 4. Straight, curved and orthogonal routing | [Three authored routes in the correspondence Space](docs/qualification/tethers/surface-routes.png) |
| 5. Liminal association and authored Tether together | [Canonical note association alongside the labelled Tether](docs/qualification/tethers/labelled-tether.png) |
| 6. Styling and endpoint controls | [Tether inspector with both endpoint fieldsets](docs/qualification/tethers/tether-inspector.png) |
| 7. Card transformed while connected | [Supporting resource unfurled into an editable letter](docs/qualification/tethers/transformed-resource.png) |
| 8. Unavailable endpoint and recovery | [Missing occurrence with its Relink control](docs/qualification/tethers/unavailable-recovery.png) |
| 9. Saved Space reopened | [Correspondence Space after reopening](docs/qualification/tethers/reopened-correspondence.png) |
| 10. Collapsed unused margins | [Letter with both functional margins closed](docs/qualification/tethers/margin-after.png) |
| 11. Revealed marginalia with stable body width | [Same letter with only its right margin open](docs/qualification/tethers/margin-right.png) |

Explicit semantic formalisation, Scroll Splicing, Standoff Transformation Semantics, orthogonal strand growth, Trails and Semantic Cartography remain on the roadmap. The finite-note investigation retains the parallel research into editing one paragraph across multiple writing surfaces. [Roadmap](SCROLLSPACE_PHASE_2_ARCHITECTURAL_INVESTIGATION.md) · [Finite note surfaces and pagination](FINITE_NOTE_SURFACES_AND_PAGINATION_REPORT.md)
