# Scroll · Phase 5 Spatial Composition

Scroll now lets an author cut a live Document into editable Sections, propose a different reading order, and attach existing materials to form orthogonal strands. The Space owns those decisions. Both Sections still edit the same source file. The `spatialComposition` feature flag enables the new tools by default.

The Desktop launcher, application switcher, window title, Flint actions and menus use **Scroll**. Its description is **A drafting table for living documents.** The application ID, commands and native `.scroll` extension retain their existing identities. The Desktop icon adapts the supplied gold scroll and star into a 256-pixel image with a separate accessible application label. [Desktop capture](docs/qualification/scroll-phase-5/00-desktop.png) · [Icon](src/assets/desktop-icons/scrollspace.png)

## Cutting and membership

Select an unfurled paper and choose **✂ Scissors**. Move over a paragraph or use the arrow keys to position the dotted line. Click or press Enter to cut. Escape cancels without dirtying the Space. Each cut takes one arrangement history entry. The upper Section retains the occurrence ID, so existing whole-surface Tethers stay attached to it. The lower Section gets a new ID. A middle Section can have two torn edges. A new logical passage preference follows the Section containing its durable source segment. Removing a lower Section by restoring the full paper leaves its occurrence-bound Tethers available for explicit relinking or restoration by arrangement Undo. [Cut model and validation](src/features/scrollspace/composition.ts)

| Source change | What the author sees |
| --- | --- |
| Edit or move a known paragraph within the supported source body | Its placement and block identities keep it in the same Section. Its position within that Section follows current canonical order. |
| Insert or split between two surviving members of the same Section | The new body paragraph appears there. Each Section uses native text editing, source Save and canonical Undo. |
| Add material at a cut or an outer boundary | The Composition inspector lists the unassigned paragraph. **Assign … here** records the author's choice in the Space. |
| Delete, absorb or move a member outside the supported body | The remaining members continue to render. The inspector reports unavailable recorded material. Canonical Undo can restore the paragraph and its membership. |
| Delete backwards or forwards across a cut | Input stops at the visible Section boundary. The neighbouring Section and canonical revision are preserved. |

Schema 5 stores the source reference, original paper geometry, historical block and placement order, each cut's original partitions, paired edge IDs, Section positions and widths, proposed order, joins, junctions and layer visibility. The mounted occurrence resolves current membership from source topology. Earlier Space formats still open through their existing decoder. Save Space writes the arrangement independently of source Save. [Manifest](src/features/scrollspace/manifest.ts) · [Membership and history tests](src/features/scrollspace/composition.test.ts)

## Sequences, joins and strands

The inspector shows historical order, current canonical order and the author's proposed order separately. **Read selected then target** puts the target immediately after the selected Section. Drag either Section by its grip. Facing cut edges in the same composition highlight and pull into alignment as they approach. The original cut partners pull more strongly. When a paper has been cut in two, release its matching edges at the snap to restore one selectable Surface where the pieces meet. **Undo Rejoin Sections** brings back both Sections at their pre-drag positions. In a paper with more than two Sections, releasing a snapped seam keeps the joined Sections individually selectable. **Join below** also remains available in the inspector.

The Composition inspector’s **Attraction radius** ranges from 16 to 96 screen pixels and is remembered in this browser. At the 48 px default, the edges snap within 12 px and pulling either Section of a spatial join more than 18 px releases it. These distances stay constant across zoom levels. Hold Alt/Option for free movement or use **Separate** in the inspector. **Restore original paper** recovers the complete unfurled occurrence at its original geometry. Arrangement Undo recovers the distributed composition.

**Attach strand** links a selected occurrence to a chosen material on the left, right or below. Branches can be moved independently and detached explicitly. Grey dashed Continuity Lines show paired historical edges, blue dotted lines show canonical order, ochre lines show proposed order, and green elbows show authored junctions. Each layer has its own saved visibility control. Hovering a cut edge or Continuity Line emphasises the pair. [Composition controls and geometry](src/features/scrollspace/composition-desk.tsx)

## Application evidence

The captures show the running application with the Bologna and Florence letters. The alternative sequence reads Section 1, then 3, then 2. The strand view uses a second complete Document as the side branch.

| Original paper | Cutting preview | Separated Sections |
| --- | --- | --- |
| ![Original Bologna letter](docs/qualification/scroll-phase-5/01-original.png) | ![Dotted cut at a paragraph boundary](docs/qualification/scroll-phase-5/02-cut-preview.png) | ![Two independently positioned Sections](docs/qualification/scroll-phase-5/03-separated.png) |

| Alternative sequence | Confirmed join | Orthogonal strands |
| --- | --- | --- |
| ![Alternative order in the Composition inspector](docs/qualification/scroll-phase-5/04-alternative.png) | ![Sections one and three joined at their edges](docs/qualification/scroll-phase-5/05-joined.png) | ![Vertical Sections and a right-hand Florence branch](docs/qualification/scroll-phase-5/06-strands.png) |

The browser cut the letter twice, edited two Sections independently, followed a pre-existing passage Tether into its new Section and checked the sticky note's paper binding. It exercised pointer-release joining, Alt suppression, cancellation, pull-apart hysteresis, alignment through typing and canonical Undo, three junctions, detach/Undo/Redo, restoration, Save, close and cold reopen. Purely spatial actions left both source files byte-identical. After a Section text edit, Save Space left the source bytes intact until explicit source Save. Interior splits, cut-boundary assignment, cross-edge deletion protection, canonical merge and Undo ran against the live editor. [Acceptance results](docs/qualification/scroll-phase-5/acceptance.json) · [Reproducible Chrome workflow](scripts/qualify-composition.mjs)

## Performance and limits

The browser compared the same visible composition with 0, 10 and 100 additional distant Sections. Sixteen alternating inputs per fixture restored the starting text. Each recorded zero magnetic candidate geometry queries, Section membership inventories, composition or Tether path calculations, repository snapshots and distant editor mounts. Distant Sections were joined in pairs. Each fixture retained ten mounted text editors and five projections. [Counts and handler samples](docs/qualification/scroll-phase-5/bounded-work.json)

The real Flint typing harness used the same Michelangelo letter, independent Space and 1,000-row vault. Two pairs compared the pre-change checkout (`dbe39bb`) with Phase 5 on the same machine, reversing execution order for the second pair. Values are synchronous handler / next-frame p95 in milliseconds.

| Pair | Before, first pass | Before, warm | Phase 5, first pass | Phase 5, warm |
| --- | ---: | ---: | ---: | ---: |
| 1 | 4.6 / 128.1 | 2.4 / 35.1 | 3.8 / 189.0 | 2.6 / 63.0 |
| 2 | 4.2 / 177.6 | 2.5 / 39.7 | 4.8 / 120.5 | 2.6 / 43.7 |

All runs restored the text and recorded zero snapshots, vault-row visits and service requests. The earlier archived Phase 4 handler p95 was 1.9 ms. A fresh pre-change run on this machine also exceeded that value. Frame times varied considerably across runs. The bounded-work counters give stronger evidence about the cost of distant Sections than these headless frame times give about physical display latency. [Paired and archived Flint measurements](docs/qualification/scroll-phase-5/flint-typing.json)

The magnetic refinement passed 35 focused tests across Scrollspace and Canvas. With the independent Scroll window open, the Flint benchmark’s warm input-handler p95 was 2.7 ms, compared with 2.6 ms in the preceding Phase 5 run. Warm frame p95 was 49.1 ms, compared with 43.7 ms. Both runs restored the fixture text and recorded zero snapshots, vault rows visited or service requests. [Flint benchmark results](docs/qualification/scroll-phase-5/flint-typing.json)

The editable partition supports owned body paragraphs on a Document or its Pages, including a singleton Document-tab shell. Complex nested body structures require editing in the source. Mounted Sections retain the normal source projection and limit the visible block outlets, navigation and native editors to their members. Source topology changes can enumerate the body. Spatial commits still validate the manifest, and culling examines the surface inventory. A confirmed join positions the lower Section’s top edge at the upper Section’s bottom edge. A chain follows growth, wrapping and shrinkage through the existing ResizeObserver. Unmounted Sections use cached or estimated geometry until measured. Reflow writes no arrangement history and performs no source transaction. Each Section retains its own header and controls.

TypeScript and the production client/server build passed. The focused run passed 79 tests across 13 files. Six additional source-save tests passed. Two previously recorded cases still expect the legacy in-tab Flint presentation when the default command opens the independent application. The production browser independently exercised manual source and Space Save. The existing Phase 4 Tether and adaptive-margin browser run also passed, including passage relocation, finite-note recovery and the distant-edge typing checks. [Existing regression debt](docs/qualification/scrollspace-2b/regressions.json)

The next milestone is **Phase 6 · Research Navigation**, combining Waypoints, Trails, jottings, sequential and synoptic Traversals, and initial Semantic Cartography. Canonical recomposition remains deferred pending Standoff Transformation Semantics, structural preflight and a qualified recovery path. [Updated roadmap](SCROLLSPACE_PHASE_2_ARCHITECTURAL_INVESTIGATION.md)

<details>
<summary>Desktop icon production</summary>

The built-in ImageGen tool used the supplied logo as its reference. The prompt was “Adapt the supplied Scroll logo into a square Mutable Desktop application icon, recognisable at 48 pixels. Retain the source logo’s warm gold unfurled upright parchment with curled upper and lower edges, small star glint above it, and deep near-black background. Enlarge and simplify the scroll silhouette, preserving the original angled view and subtle gold shading. No lettering, border or captions. Full bleed square.”

</details>
