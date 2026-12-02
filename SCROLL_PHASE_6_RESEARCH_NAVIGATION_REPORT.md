# Scroll Phase 6 · Research Navigation and Semantic Cartography

A reader can start a Trail from a selected passage, record why it led to the next stop, and open the complete participating letters side by side. The default-on `researchNavigation` feature adds the **Trails** and **Map view** controls to Scroll. Flint’s native text context menu can create Waypoints and open the research library.

## Waypoints, visits and saves

**Start Trail Here** creates the first Waypoint and visit. **Create Waypoint** also works independently and appends a visit when a Trail is active. **Add Waypoint to Trail** starts a Trail if needed. The keyboard alternatives are Command/Control–Alt–W to create and Command/Control–Alt–Shift–W to start. **Mark source** marks the selected Document or owned note. The library supports naming, commentary, reuse, retirement and explicit relinking.

| Owner | What is stored | How it is saved |
| --- | --- | --- |
| Source Document | A Waypoint ID on the Document, owned Block or Liminal note. A precise selection carries its Waypoint ID on a durable Portal passage segment. | Existing source Save |
| Global Waypoint | Source resource ID, target kind, durable target IDs, title, commentary and retirement state | **Save Waypoints** writes changed `.waypoint` records |
| Trail | Ordered visits with individual IDs and jottings keyed by both visit IDs | **Save Trail** writes its `.trail` file |
| Saved traversal arrangement | The Trail ID and ordinary Scroll surfaces, positions, widths and connections | **Save Space** writes schema 6 `.scroll` |
| Current reading position | Last visited stop ID per Trail | Browser tab session |

The vault holds separate research files named by UUID. Saves use expected hashes and staged publication. A Trail may refer to the same Waypoint several times. Removing or moving a visit preserves its commentary under **Displaced jottings**. Restoring the same adjacency restores the jotting. The author can also explicitly assign a displaced jotting to an empty transition.

**Reveal Waypoint** verifies the source and resolves the recorded identity. Traversal distinguishes an available target, a missing local marker, an unavailable source, a deleted or ambiguous target, and a retired Waypoint. **Relink Waypoint Here** changes the global target after the author selects its replacement. Recovery never searches for matching wording. Research saves and source saves remain independent.

## Reading a Trail

**First**, **Previous**, **Next** and numbered stops navigate sequentially, including when Flint has no ordinary source tab open. **Open Trail in Scroll** gathers one complete unfurled Document per source, in first-visit order. The author can move the papers and save the arrangement. Reopening resolves its Trail by ID.

The shared endpoint geometry places numbered indicators and copper paths beside the relevant text. Repeated visits retain their numbers. Jottings appear on the transitions and remain editable in the panel. Hover or keyboard focus lifts the marked Block visually and highlights its incident paths. Passage emphasis uses the existing temporary SVG range renderer. These effects leave native text, spatial history and authored geometry untouched.

| Waypoint creation | Trail and connecting jotting |
| --- | --- |
| ![Context menu on selected text in the Bologna letter](docs/qualification/scroll-phase-6/01-create-waypoint.png) | ![Authored visits and the dating comparison](docs/qualification/scroll-phase-6/02-trail.png) |
| **Sequential traversal** | **Synoptic traversal** |
| ![Current stop and traversal controls](docs/qualification/scroll-phase-6/03-sequential.png) | ![Two complete letters with numbered stops and a connecting jotting](docs/qualification/scroll-phase-6/04-synoptic.png) |
| **Surrounding text** | **Temporary stop emphasis** |
| ![Marked passages within the full Bologna letter](docs/qualification/scroll-phase-6/05-waypoint-context.png) | ![The selected stop and its incident transition](docs/qualification/scroll-phase-6/06-focus.png) |

## Semantic Cartography

**Map view** offers Textual, Structural, Semantic and Auto. Auto uses native text at 50% zoom and above, structure from 28% to below 50%, and semantic summaries below 28%. Explicit modes permit inspection at reading scale. Structure, entities, Claims, Relationships, Waypoints, Trail connections and authored spatial connections have separate switches.

Structural summaries show available Page divisions, paragraph density, annotation counts on inspection, notes and Trail locations. Semantic summaries reuse authored entity and Claim references and the Document’s Gloss relationship index. **Refresh summary** requests existing SQLite Claim evidence and Cardex Relationships for a small selection of linked entities. Choosing an anchored item returns to its source Block or current property range. Sources without semantic records retain their structure. Camera movement reuses cached summaries. Overview connections simplify to links between Documents.

| Structural view | Semantic view |
| --- | --- |
| ![Paragraph density and Waypoint locations for both letters](docs/qualification/scroll-phase-6/07-structural.png) | ![Linked entities, a Claim and an authored Relationship](docs/qualification/scroll-phase-6/08-semantic.png) |

## Focused qualification

The Chrome workflow used disposable native copies of the Bologna and Florence letters and production storage routers. The Bologna letter retained its imported entity references. The fixture seeded one Claim and four Relationships before launching Scroll. Their counts stayed constant throughout the run. The second letter exercised the structural fallback.

The workflow exercised contextual creation, Document and owned-note Waypoints, shared Waypoints in two Trails, insertion, removal, reordering, displaced commentary, traversal in both directions, direct selection, relinking after local deletion, managed source relocation, stale-save rejection and reopening a rearranged synoptic Space. Presentation operations preserved the canonical revision after admission. The test also verified unchanged source bytes after research-only saves. [Browser checks](scripts/qualify-scroll-research.mjs) · [Recorded results](docs/qualification/scroll-phase-6/results.json)

| Additional distant Documents and visits | Mounted occurrences | Native text editors | Summary inventories | Target resolutions | Repository snapshots | API requests |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 2 | 13 | 0 | 0 | 0 | 0 |
| 100 | 2 | 13 | 0 | 0 | 0 | 0 |

Ten alternating edits restored the original text in each fixture. The request counter covered typing and subsequent camera movement. Mounted marker identities determine which passage endpoints receive geometry observers. Unmount releases those observers and their temporary range collections.

The focused suite passed 46 tests across eight files. TypeScript, the production client/server build, and importing the compiled research storage router passed. Chrome also opened the research library from Flint’s native context menu.

The real Flint benchmark used the same letter and a 1,000-row vault with independent Scroll open. In consecutive flag-off and flag-on runs, warm input-handler p95 measured 3.6 ms and 2.6 ms respectively. An earlier enabled run overlapping the build measured 6.1 ms. All runs restored the text with zero snapshots, vault rows visited or service requests. Frame timings varied substantially across runs, so these samples do not establish a user-visible speedup. [Flint measurements](docs/qualification/scroll-phase-6/flint-typing.json)

## Limits of this generation

- A precise passage Waypoint covers one owned native text Block. Read-only sources support traversal of saved markers. Creating a local marker requires a writable source.
- Research discovery covers the selected vault root. A missing file can be restored under its recorded identity. Reconciling concurrent edits to the same resource is manual.
- The arrangement records its source set when generated. Regenerating from the Trail gathers newly introduced Documents. Jottings and stop order come from the referenced Trail whenever the saved arrangement opens.
- Structural sampling is capped at 120 paragraphs or 500 visited placements. The map draws up to 40 density bars and six items per semantic category. Database refresh reads up to eight pieces of Claim evidence and Relationships for up to four prominent entities. Cached summaries refresh on request.
- At reading scale, passage-to-passage paths need both endpoints on screen. The traversal panel retains the complete sequence. Camera and hover are presentation state. Full-suite stabilization and advanced graph layout remain deferred.
