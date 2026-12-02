# Scrollspace Phase 2A — The Persistent Space

1 December 2026 · Mutable OS

**Scrollspace now opens as a Desktop application and saves arrangements as independent `.scroll` files.** In Flint, choose **Open in Scrollspace**. Drag **Move scroll** or focus the handle and use the arrow keys. Choose **Save Space** to write the arrangement. **Open in Flint** returns to the canonical Document. The desktop icon, workspace menu and Space Library provide additional entry points. The application name is provisional.

![The running Scrollspace application showing the February 1507 letter, a dotted grid, separate save controls and signed coordinates](docs/qualification/scrollspace-2a/persistent-space.png)

## Resource, application and history boundaries

| Owner | What it retains | What Save or Undo does |
|---|---|---|
| Space | Stable Space and occurrence IDs, title, optional principal role, source identity and optional location hint, signed paper position, width, stacking order and grid settings | Manual Save serializes the Space manifest. Each completed move or grid change creates one spatial undo entry. Undo back to the acknowledged state clears its dirty indicator. |
| Source Document | Canonical block and content records, standoff properties, selection/editing machinery and the repository's existing history | Source Save uses the existing Document saver and binding. A text edit is visible to the open Flint occurrence. Canonical Undo retains workspace history order. |
| Open presentation | Active Space tab, camera, local extent, drag preview, overview bitmap, focus and reading-position bookmarks | Panning, zooming, cancelling a move or entering overview produces no document or Space history entry. |

The default-enabled `persistentScrollspace` flag registers an application, a Desktop presentation, the `scrollspace.open` command and its dedicated window. It uses the existing retained-session and native-persistence capabilities. Disabling the new feature leaves the existing `scrollspace` flag in control of the qualified in-place presentation. The Desktop icon reuses an existing asset while the name is provisional. Spaces open in independent tabs, with one live Space paper. The original Flint tab can remain open. The initial launch uses the usual workspace window-creation command. Subsequent spatial edits belong to the Space session. **Close Space** prompts before discarding unsaved arrangement changes. Closing the Desktop window can be reversed during the workspace session. [Application registration and shell](src/features/scrollspace/application.tsx) · [Desktop launcher](src/application/desktop-applications.tsx) · [Workspace menu](src/demo/workspace-demo.tsx) · [Flags](src/configuration.ts)

**Open and resolution.** An explicit Flint navigation locates matching principal references in open tabs and saved manifests. It opens the unique match, displays a chooser for multiple matches, or creates a Space with a fresh identity. The Library also offers **New Space for this Document**. Each tab retains its own file binding and history. The manifest accepts an absent principal and an empty surface list. The creation workflow in this release begins with a Document. No canonical text is serialized into the arrangement. [Version 1 codec](src/features/scrollspace/manifest.ts) · [Explorer dispatch](src/features/flint/vault-view.tsx)

Opening a saved Space resolves the source against the vault's verified native inventory and checks identity and byte evidence. A recognized compatible source can use its saved location hint with an expected ID. Moving a native file via the vault's relocation operation preserves its association. Missing, replaced, ambiguous or unverifiable sources leave the occurrence and arrangement available with a diagnostic and retry action. Missing-target recovery cannot select a different Document merely because it occupies the old path. Duplicate Space identities block opening, and superseded asynchronous Opens cannot replace a later selection. [Source resolution](src/features/scrollspace/application.tsx) · [Native verification and admission](src/persistence/native-session.ts)

**Manual Save.** The header shows separate arrangement and source dirty states. Cmd/Ctrl-S in the source routes to the Document saver. The same shortcut on Space chrome saves the arrangement. The spatial Undo/Redo controls label the pending action. Native text fields retain their own text Undo. Save All captures its target tab and filename, attempts the applicable saves and reports each result. An external Space conflict after a successful source save leaves the Document clean and the Space dirty.

![A source save succeeds while an external arrangement conflict leaves the Space dirty in the running application](docs/qualification/scrollspace-2a/partial-save.png)

The storage router confines `.scroll` paths to the configured store, validates the version and fields, rejects invalid files and symlink file targets, and publishes a staged file. First Save uses a create-only link. Overwrite checks the Space identity and expected hash under the storage coordinator and rechecks the file after staging. Readers receive a whole file. A repeated identical write can acknowledge an already published capture. After an indeterminate response the client reconciles that capture on manual retry. Changes authored while Save is in flight remain dirty. The routes serve both the active Cavern and the configured development store. Source and Space publication are separate operations. [Resource session](src/features/scrollspace/resource.ts) · [HTTP routes](server/workspace-store.ts) · [Store tests](server/workspace-store.test.ts) · [History and lost-response checks](src/features/scrollspace/resource.test.ts)

## Spatial presentation

The Space uses a private `RetainedDocumentHost` with an explicit source ID and the existing `TransientDocumentView`. It retains the qualified text renderer, selection, annotation SVG, scaled native scrollport, document overview and explicit **Return to Editing**. Navigation from an editable passage uses its placement and selection where the receiving host can resolve it. Neither camera gestures nor surface gestures create document projections. [Retained host](src/rendering/retained-document-view.tsx) · [Principal document renderer](src/rendering/transient-document-view.tsx) · [Camera and movement](src/features/scrollspace/presentation.tsx)

The background is one CSS gradient. Dots or graph lines follow world zero, with contrast for light and dark themes. The displayed interval changes in powers of two as camera scale changes. Snapping uses the manifest's world interval at every zoom. Plain background is available. The move handle uses Canvas pointer capture and frame-coalesced previews. Crossing the minimum world extent expands it in whole chunks and compensates the native scroll offset; this avoids rounding drift across successive fractional pointer samples. The virtual flow receives the local vertical origin change. Camera updates have no reason to send this change or measure text. [Grid and paper styles](src/features/scrollspace/scrollspace.css) · [Interaction controller](src/features/canvas/interactions.ts) · [Virtual row origin](src/rendering/virtual-text-flow.tsx)

## Qualification

The browser qualification launches the actual Flint and Scrollspace windows in a fresh workspace, with a temporary vault and the production native and Space storage routers. The historical letter fixture is copied before the run. A second run uses 128 paragraph blocks and checks virtualisation and the fitted overview. [Browser harness](scripts/qualify-persistent-space.mjs) · [Measurements and assertions](docs/qualification/scrollspace-2a/qualification.json)

| Scenario | Observed result |
|---|---|
| Independent arrangements | The move to (−32, −32), grid choice and snapping survived Save, close and reopen. A second Space for the same Document opened at (0, 0), acquired a different ID and saved to a separate file. The original source was byte-identical after spatial operations. Opening its saved arrangement from the Flint Explorer dispatched to Scrollspace. |
| Signed movement at 125% | Pointer cancellation restored the prior position. A snapped drag reached (−96, −96). One spatial Undo restored both coordinates. The measured client position of world zero drifted 0 CSS pixels in the tested drag. |
| Bounded camera and movement work | Repository revision stayed at 3, with three projections including the workspace and two retained document sessions across the gestures. Instrumentation recorded zero full snapshots and zero projection builds. Zoom and Return to Scroll sent no surface-origin invalidation. |
| Source editing and keyboard routing | Browser text insertion dirtied only the source. Text Undo/Redo restored the respective contents. Cmd/Ctrl-S in the source wrote the original Document. Chrome-focused Undo/Redo restored arrangement history independently. Native filename-field Undo left the source revision and scroll position intact. |
| File conflicts, stale responses and recovery | Save All published source text and reported a conflicting external Space change. Dirty indicators matched the files. A later Open won against a delayed earlier file read. Duplicate Space IDs were refused. The storage/session tests cover concurrent writes, schema rejection, symlinks, lost replies and edits during I/O. |
| Cold reopen and missing source | After a real vault rename, a fresh workspace opened the saved Space and resolved the renamed source. Removing the source produced a labelled placeholder and retained its position. |
| Virtual paper | The 128-paragraph Space activated virtual flow, entered overview and returned to editing with fewer than 50 mounted text editors. The same move and file checks passed on this fixture. |

### Typing and headed camera measurements

The real Flint typing harness edited its 499-character letter paragraph through the normal input gateway, with 1,000 unrelated Explorer rows. Each row below used a fresh Chrome process with two consecutive 40-event bursts. The compact comparison used ordinary Flint with the feature available. The expanded Flint control disabled the new application. The persistent Space runs kept the original Flint occurrence alive. [Benchmark](scripts/benchmark-flint-typing-browser.mjs) · [Recorded counters and distributions](docs/qualification/scrollspace-2a/qualification.json)

| Host and representation | First handler p95, ms | Warm handler p95, ms | Warm next-frame p95, ms |
|---|---:|---:|---:|
| Flint, compact | 3.6 | 1.8 | 25.8 |
| Persistent Space, compact | 4.6 | 2.6 | 41.8 |
| Flint control, expanded | 5.8 | 4.5 | 16.9 |
| Persistent Space, expanded | 10.0 | 8.7 | 31.5 |

Every instrumented burst produced 40 bounded local inline commits, zero snapshots, zero global reference or projection rebuilds, zero unrelated annotation/payload reads, zero vault calls and zero unrelated Explorer row mutations. The additional live occurrence had higher handler and frame tails in both comparisons. These runs establish bounded work. Their timing differences warrant profiling before adding more live surfaces.

A separate **headed** Chrome run with the default GPU exercised the retained Phase 1 fallback on 128 longer paragraphs. Across 30 frame intervals, pan p95 was 17.6 ms with an 18.8 ms maximum, and zoom p95 was 18.2 ms with a 22.4 ms maximum. Both recorded zero native Range reads and zero canonical revisions. Distant reveal remained visibly slower in the measurements, taking 193–558 ms across four zoom settings. Entering extreme-fit overview kept all ten previously mounted editors and restored the original selection. The four presentation cycles released all three camera listeners on exit. The earlier cold pan tail did not reproduce in this headed sample. Browser animation-frame timing does not measure physical display latency. [Phase 1 camera qualifier](scripts/qualify-scrollspace.mjs) · [Headed measurements](docs/qualification/scrollspace-2a/qualification.json)

Eight focused regression suites passed **103 tests**, covering Space history and storage, desktop launch, retained host presentations, Flint vault integration, structural performance, managed desktop persistence and native vault browsing. To repeat the end-to-end run, invoke `node scripts/qualify-persistent-space.mjs` with Playwright Core available and Chrome installed. `PLAYWRIGHT_MODULE` can point to a local module installation. Set `SCROLLSPACE_PARAGRAPHS=128 SCROLLSPACE_FIT_STRESS=1` for the virtual fixture. For the paired typing check, set `SCROLLSPACE_COMPARE=1 BENCHMARK_VAULT_SIZE=1000` and vary `BENCHMARK_PERSISTENT_SPACE` and `BENCHMARK_COMPACT` in separate processes.

With both milestones integrated, 210 tests passed across 16 suites, including retained document sessions, host transfers and Canvas pointer interactions. Client and server typechecking and both production builds passed. Vite reported its bundle-size warning.

## Limits and next milestone

- Version 1 supports one live paper per Space. Source recovery supports verified resolution, a placeholder and retry. An externally moved compatible-format file outside native discovery can require reconciliation in Flint. Save an initially unbound source before relying on its availability in a different workspace.
- File discovery traverses the selected folder on explicit library/open actions. Text editing and camera movement do not trigger it. A very large vault may benefit from a cached association inventory. Hash checks and the shared coordinator fence application writers. External processes that ignore the coordinator do not participate in a filesystem-wide transaction.
- Browser qualification used desktop Chrome on macOS. The Portal report separately covers IME composition. Physical input-method and display testing across platforms remains outstanding. Interleaved canonical history across Documents retains its existing order.
- The next implementation milestone should gate a second live Space surface on two-dimensional culling, bounded projection lifetimes, command and focus ownership, and the 1/10/100 distant-occurrence comparison. Profile typing with two visible occurrences and distant reveal first. Ordinary Flint Portals can progress independently to read-only durable passage targets. [Updated roadmap](SCROLLSPACE_PHASE_2_ARCHITECTURAL_INVESTIGATION.md) · [Portal Phase 1](PORTAL_PHASE_1_IMPLEMENTATION_REPORT.md)
