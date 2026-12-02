# Portal Phase 1A — Frictionless Portal Creation

1 December 2026

In ordinary Flint, open a paragraph’s block menu and choose **Create Portal from Block**. The whole paragraph appears beside the document immediately. To cite another document, use **Copy as Portal** on its paragraph, switch to the manuscript and choose **Paste Portal** from a manuscript paragraph’s menu. The supporting tab can then close. Its Portal continues to edit and save the canonical source.

![The block menu of the running Flint editor with Create Portal from Block, Copy as Portal and Paste Portal](docs/qualification/portal-1a/create-from-block.png)

## Creation and ownership

- The three commands use the existing command registry, selection-aware standoff mount actions and keyboard-accessible block menu. The clicked occurrence resolves the source placement. The destination’s visible ordinary Flint tab determines ownership. A partial selection still creates a whole-paragraph Portal. The same menu serves pointer and keyboard invocation, so a second slash-command interface adds little for this milestone. The independent, default-enabled `contextualPortals` flag requires the existing `flintPortals` feature. [Command registration](src/features/portals/context.ts) · [Standoff context actions](src/rendering/standoff-editor-view.tsx)
- The first creation assigns a stable ID to a **Working cluster**. Later creations join the active cluster. One owner metadata transaction writes the definition, membership, initial geometry and any newly required cluster. Undo removes the entire creation. Redo restores the same IDs and arrangement. The manager supports renaming, starting another working cluster, switching, reusing definitions and relinking. The active cluster survives a switch away from its tab within the Flint window. The saved cluster can be selected after a cold open. [Owning document and active tab](src/application/document-application-capabilities.tsx) · [Cluster and panel actions](src/features/portals/flint-portals.tsx)
- A provisional title uses up to eight words from the canonical paragraph, with a document-label fallback for empty text. **Portal actions → Rename Portal** edits it. Initial placement compares the two margins and available vertical positions against the destination paragraph and visible panels. The calculation reads host geometry once per creation and compensates for desktop scale. A brief panel outline and the existing temporary SVG text highlight identify a new same-document Portal. A connector would require observing movement in two independent scrollports. The panel uses the source label and **Open in Source** for subsequent navigation. [Placement](src/features/portals/position.ts) · [Range decorations](src/runtime/session-decorations.ts)

![An automatically titled Portal in a working cluster beside the source paragraph](docs/qualification/portal-1a/working-cluster.png)

## Clipboard and persistence

The system clipboard carries a portable text URI beginning with `mutable-portal:`. Its versioned payload identifies the document and block, durable placement when available, and optional location hint. The representation contains zero paragraph characters or cluster geometry. Plain-text clipboard support also allows the reference to pass through other applications. Ordinary Paste inserts the literal reference as text. Only **Paste Portal** interprets it. Both commands use the existing asynchronous clipboard transport where supported. [Reference codec and transport](src/features/portals/context.ts) · [Clipboard transport](src/interchange/transport.ts)

Explicit paste validates the version, size, field set, selector and allowed path form. It resolves against the current source or admits it through verified native discovery, checks for a unique supported whole paragraph, and rechecks the destination before writing. A stale clipboard response after switching documents cannot attach to the new owner. An unsupported library or read-only owner prevents arrangement writes. A readable, read-only source uses the existing passive paragraph renderer. The source and the owner remain independently manually saveable. The on-disk Portal library stays at version 1. [Schema and occurrence resolution](src/features/portals/model.ts)

## Resource and presentation lifetimes

| Lifetime | Behaviour |
|---|---|
| Canonical resource | The workspace object bank and native document service own the content, binding, history and dirty generation. A closed tab’s unsaved document remains reopenable in the workspace. Native persistence guards workspace exit with dirty resources. |
| Ordinary source tab | Closing this presentation releases its private projection and editor outlets. An active composition can defer or prevent closure. The supporting tab can be absent throughout cold Portal resolution. |
| Definition and cluster | The owner document’s manual Save persists the stable selector and layout. Membership removal and definition deletion operate on the owner. |
| Visible Portal | An independent child-rooted retained session binds Save to the source document ID. Collapsing, closing or leaving its cluster releases its editor. Restoring the Portal resolves the current source afresh. |
| Final reader | Closing the last editor can release the final live projection. The native service continues protecting dirty canonical content. Clean canonical resources follow the workspace’s existing object-bank lifetime. |

The browser proof below found no ordinary supporting-document session after the source tab closed. Reloading the owner in a fresh workspace created just one ordinary tab while the cross-document Portal resolved. These behaviours use the existing retained session and manual-save services. [Session ownership](src/application/document-sessions.ts) · [Dirty-resource guard](src/persistence/native-session.ts)

![Editing the supporting document in the floating Portal with only the manuscript tab open](docs/qualification/portal-1a/closed-source.png)

## Qualification

The browser ran real Flint with a historical letter, a separate bibliography, 1,000 unrelated Explorer entries and native storage routes backed by temporary physical files. Both compact and expanded text passed. The same scenarios exercised the block menu, OS clipboard, browser input, native saver and a fresh workspace. [Browser qualifier](scripts/qualify-contextual-portals.mjs) · [Compact results](docs/qualification/portal-1a/compact.json) · [Expanded results](docs/qualification/portal-1a/expanded.json)

| Scenario | Observed result |
|---|---|
| First and second creation | The first command produced one canonical revision, a titled visible Portal and one working cluster. A second command joined that cluster. Renaming the cluster and the provisional Portal title updated their authored values. Undo of first creation removed the cluster and definition together. Redo restored the Portal with the paragraph untouched. |
| Clipboard routing | Copy produced the supporting document ID, block ID, placement ID and file hint. Ordinary Paste inserted text and Undo restored the manuscript. Explicit Paste created the cross-document Portal. An intentionally delayed clipboard response after a tab switch made zero new definitions. |
| Closing and editing | A Chrome IME composition survived an attempted source-tab close. After closure the cross-document Portal accepted further text. **Save Source** wrote the supporting file. Reopening its tab showed the exact edited text. |
| Final consumer | Four collapse/expand cycles each released and reacquired one session. Closing the final Portal on a dirty source released its session, preserved the dirty text on reopen and triggered the native workspace exit guard. |
| Cold restore and failure | The saved owner reopened with its cluster. After vault relocation, the Portal resolved the renamed source with just the owner’s ordinary tab open. Removing the file on a later cold open produced an unavailable panel and a resolution diagnostic. |
| Feature controls | Disabling contextual creation restored the existing block menu while keeping the Phase 1 manager available. |

The 12 focused regression suites passed 150 tests, including Portal codecs, real Flint menus, host transfers, retained session lifetime, native resources and bounded structural work. The original manager-based Phase 1 browser workflow also passed, including drag cancellation, source relinking and source-aware Save. Client and server typechecking and both production builds passed.

The single compact creation measured 30.0 ms in command dispatch and 41.8 ms to the next frame callback. Its expanded counterpart measured 35.5 ms and 47.5 ms. These are individual creation observations, including mounting a real editor. The repeated typing comparison measures dormant, related, unrelated and released occurrences separately. [Shared occurrence performance](SHARED_OCCURRENCE_PERFORMANCE_QUALIFICATION_REPORT.md)

## Boundaries and next milestone

Whole standoff paragraph leaves are the supported target. Source lookup can require explicit relinking for a compatible file moved outside verified discovery. Browsers and OS policies vary in their support for asynchronous clipboard permissions. The portable URI is intentionally literal when pasted into a conventional text editor. Very narrow hosts can have insufficient room to keep every open panel clear of the text. The existing move, resize and collapse controls remain available.

Portal Phase 2 should qualify durable read-only passage selectors and bounded section selectors before extending editing across their boundaries. Scry, CARDex and Explorer can reuse the versioned reference once their source and destination ownership are qualified. [Roadmap](SCROLLSPACE_PHASE_2_ARCHITECTURAL_INVESTIGATION.md)
