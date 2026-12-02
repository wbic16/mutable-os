# Portal Phase 1 — Ordinary Flint Portals

1 December 2026

Open a Document in desktop Flint and choose **Portals** at the lower right of the editor. Create a named cluster, choose a source Document and paragraph, give the Portal a title and select **Add Portal**. The floating paragraph is a live occurrence of its source. The owner and source may be different Documents. The default-enabled `flintPortals` flag controls this feature independently of Scrollspace.

![Two floating Portals in the running Flint application, showing the current letter and a separate bibliographical source](docs/qualification/flint-portals/floating-portals.png)

## What shipped

| Action | Effect |
|---|---|
| Edit text or its inline selection in a supported Portal | Uses the canonical paragraph, existing standoff renderer and editor input gateway. Other mounted occurrences reflect committed edits. Cmd/Ctrl-Z and Redo use existing repository history. |
| Drag the handle, move it with arrow keys, or choose Widen/Narrow | Changes the selected cluster's arrangement. A pointer drag previews locally and commits once on release. Escape cancels the preview. The containing Document owns the authored change. |
| Collapse or close a visible panel | Releases its retained editor session. The cluster membership and source content remain available. **Show cluster** restores the saved arrangement. |
| Remove from cluster | Removes just that membership and its position. The same definition can be used by other clusters. |
| Delete definition | Requires confirmation and removes that definition and its memberships from the owning Document. Source text survives. This edit is undoable. |
| Open in Source | Selects the canonical source Document in Flint and reveals the target block through the existing occurrence-aware navigation path. |
| Save Source or Cmd/Ctrl-S in the projected editor | Sends the explicit source Document identity to Flint's existing manual saver. The owner's ordinary Save persists the cluster. Authoring a Portal never requests a background save. |

The source picker displays short excerpts on demand. It accepts owned whole standoff paragraph leaves, including same-document targets. It stops at other Document roots, external references and Portal subtrees. Unknown selectors, missing blocks and ambiguous matches produce a labelled unavailable panel with **Retry** and **Relink**. The source label identifies read-only presentations. **Open in Source** is available from the panel actions. Paragraph splitting and deleting the whole block through its keyboard command direct the author back to the source.

![Named Portal cluster controls in the running Flint application](docs/qualification/flint-portals/named-cluster.png)

## Ownership and reuse

- The owning Document stores a versioned `metadata.flintPortals` library. Definitions contain an ID, title and source selector. Each named cluster stores its own member IDs, positions and widths. Joining two clusters to one definition creates two independent layouts. Closing a cluster, collapsing panels, selection, drag previews, active cluster and editor mount keys are session state. A fresh open displays the principal text until the author chooses a cluster. Unknown library versions or incompatible fields disable arrangement writes, preserving the original metadata. [Model and schema validation](src/features/portals/model.ts)
- The target selector binds a Document ID to a block ID and, when available, a durable placement ID. A saved path is an optional hint. Verified native discovery can open a moved file by identity and byte hash. A recognized-format fallback checks the stored hint against the current vault listing and requires the same resource ID. An unavailable legacy target can be explicitly relinked. A closed manager and hidden cluster hold no Portal structure observer. A committed inline edit bypasses the selector-inventory observer. A bounded canonical transaction verifies that an arrangement edit changes only the owning Document’s validated Portal library, then updates the affected projections and dirty state. [Host and target resolution](src/application/document-application-capabilities.tsx) · [Native persistence](src/persistence/native-session.ts)
- `ParagraphOccurrence` mounts a private view at the source placement with `DocumentSessionStore.mount`, `ReactiveViewProvider` and `BlockOutlet`. The host passes `sourceDocumentId` explicitly. The source Save route resolves the originating mounted session, including when its root is a paragraph. Each session has its own occurrence keys and uses the existing editor, source records, input gateway, canonical Undo and standoff geometry. Showing or moving a panel creates no text copy. [Floating layer and renderer](src/features/portals/flint-portals.tsx) · [Retained sessions](src/application/document-sessions.ts) · [Flint shortcut routing](src/features/flint/shell.tsx) · [Scoped block commands](src/input/gateway.ts)
- The floating layer is a sibling of the principal Document tabs. Transparent areas pass pointer input to the normal editor and Drawers. Panel geometry uses host-local CSS pixels. The source remains a native text editor inside its panel. [Panel styles](src/features/portals/portals.css)

## Browser and regression qualification

The real Flint harness opened a copy of the February 1507 Michelangelo letter and rendered 1,000 unrelated Explorer rows. A separate bibliographical Document provided the cross-document target. Native Open, Save, discovery and relocation for the acceptance scenario used production storage routes backed by an isolated temporary directory. The Explorer stress inventory used the benchmark's in-memory listing. The cold-open check started a fresh workspace with only the owner loaded, discovered the renamed source in the physical test vault and reopened the cluster.

| Qualification | Observed result |
|---|---|
| Same-document editing and history | Browser text input in the Portal appeared in the principal paragraph. Native keyboard Undo and Redo updated both views. |
| Cross-document editing and source Save | A browser insertion in the bibliographical Portal reached its source. Cmd-S published the source to `sources.ink`. The owning Document's separate Save published `letter.ink`. Physical bytes matched the native encoder's captured generations. The owner contained the two definitions and their arrangements, with no copied cross-document paragraph. |
| Input ownership and focus transfer | Chrome's IME input protocol started composition. Attempting to close the panel preserved its live mount. Committing the accented character updated the principal occurrence. **Open in Source** reached the target Document. |
| Cluster persistence and moved sources | The restored owner preserved both Portals and the adjusted position and width. Physical relocation to `renamed.ink` preserved both files' contents. A fresh Flint workspace reopened the cluster, resolved the new filename and displayed the saved source text. |
| Unavailable targets, relinking and lifetime | Removing a target block produced a visible unavailable panel. Relinking restored a supported paragraph. A cancelled pointer drag generated zero commits and a completed drag generated one. Six collapse/expand cycles released and recreated exactly one session each. Selector tests excluded nested Document and Portal subtrees and rejected ambiguous legacy selectors. |
| Feature and representation coverage | The disabled feature removed the Portal affordance from ordinary Flint. Compact and legacy expanded paragraph representations both passed browser typing, shared history, source Save, composition and cold reopen. |

Seven regression suites passed **70 tests** covering the Portal model and native codec, Flint shell, retained host presentation, structural performance, Liminal Spaces and Semantic Drawer interaction. The Portal model tests also exercised a real native encode/decode round trip, malformed and newer schemas, independent cluster geometry, nested targets and durable placement disambiguation. [Portal regression tests](src/features/portals/model.test.ts) · [Browser qualification script](scripts/qualify-flint-portals.mjs) · [Browser assertions](docs/qualification/flint-portals/portal-qualification.json)

The final regression run across both milestones passed 210 tests in 16 suites. It included the shared session and host-transfer tests. Client and server typechecking and both production builds passed.

## Typing measurements

Headless Chrome 158 ran two 40-event insert/delete bursts per process on the 499-character paragraph. The first burst carried structural-work and unrelated-row counters. The second measured warmed typing. Times below are milliseconds. Each row is one process on the same machine. The initial baseline predates the Portal UI. The closed and active runs used the new default-enabled feature.

| Compact text condition | First handler p50 / p95 | Warm handler p50 / p95 | Warm queued caret p95 | Warm next-frame p50 / p95 |
|---|---:|---:|---:|---:|
| Initial ordinary Flint baseline | 1.5 / 5.8 | 1.5 / 2.6 | 0.1 | 16.6 / 17.9 |
| Ordinary Flint, manager closed | 1.4 / 2.8 | 1.3 / 1.5 | 0.1 | 16.7 / 17.0 |
| One visible Portal showing the edited paragraph | 2.1 / 3.6 | 2.0 / 2.6 | 0.1 | 19.2 / 22.1 |

Across these runs, all 40 instrumented edits took the bounded inline path, with zero repository snapshots, global reference rebuilds, projection rebuilds, unrelated payload/annotation reads, vault discovery calls, unrelated Explorer mutations, worker starts or service requests. Rendering a second visible occurrence of the *edited* paragraph incurs real work. Its warm frame tail increased on this fixture. Browser frame callbacks measure scheduling, and physical display latency requires separate measurement. [Typing results and work counters](docs/qualification/flint-portals/typing.json) · [Flint benchmark](scripts/benchmark-flint-typing-browser.mjs)

Reproduce the full browser qualification from the repository root with `BENCHMARK_PORTALS=1 BENCHMARK_COMPACT=1 BENCHMARK_VAULT_SIZE=1000 SCROLLSPACE_COMPARE=1 BENCHMARK_OUTPUT=/tmp/flint-portals node scripts/benchmark-flint-typing-browser.mjs`. Set `BENCHMARK_COMPACT=0` to exercise expanded text. Omit `BENCHMARK_PORTALS` and set `BENCHMARK_FLINT_PORTALS=false` for the feature-disabled control.

## Limits and next milestone

The supported editable representation is an ordinary whole standoff paragraph leaf. Structured descendants, external target recursion, partial ranges and cross-block editing require separate command-scope and anchor qualification. A compatible source moved outside native identity discovery may need to be opened in Flint or explicitly relinked. Clusters use the owning Document's canonical history and manual Save. A busy or unavailable source saver can surface an error independently of the owner's save status.

The browser exercised an accented composition with Chrome's IME protocol. Physical platform composition services, additional browsers and very large visible clusters still need device testing. Investigate frame-tail growth as the number of simultaneously visible views of one edited paragraph increases. The next Portal milestone should qualify read-only durable passage targets and navigation. Editable cropped ranges need a separate selection, clipboard, deletion and IME boundary design.
