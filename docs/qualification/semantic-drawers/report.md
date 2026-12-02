# Semantic Drawers in Flint

Footnotes and Ghosts now share a drawer header, resize boundary, settings popover, collapse and close controls. Open either from **Drawers** on the active page. Drag the top handle, use its arrow keys, or change Height in settings. Double-click fits the content. Collapse keeps the editors mounted, and the preferred expanded height survives reopening and reloading in the same browser.

Footnotes retain their native editable blocks, marker styles, referent menus and document order. Each note has a marker gutter separate from its editor controls. Ghosts retain their archival cards, search, filters, anchor visibility, retrospective annotation and restoration commands. Annotation history and the old row beneath the toolbar remain removed at the author's request.

## Screenshots

The three captures use the same native letter in Flint, with two footnotes and one unwritten passage. The light and dark examples show sustained pointer hover. The document keeps its authored page colors.

| Previous Footnotes drawer | Footnote linked to its reference | Ghost linked to its diamond |
| --- | --- | --- |
| [![Previous drawer](footnotes-before.png)](footnotes-before.png) | [![Light footnote drawer with thread](footnotes-light.png)](footnotes-light.png) | [![Dark ghost drawer with thread](ghosts-dark.png)](ghosts-dark.png) |

## Reusable infrastructure

- **SemanticDrawer** owns presentation and accepts the title, count, primary actions, settings, content and relationship scope. The page picker continues to own the fixed overlay. Existing liminal page frames can host the same shell. Drawer height and thread preferences use browser presentation storage. Manual document save and Undo continue to govern content edits.
- **DrawerInteraction** indexes mounted anchors and entries by semantic resource. Each binding can also identify an individual standoff relationship. This lets one diamond represent several ghosts and one ghost have several anchors. Pointer and keyboard interactions use the same registry. Unmounting an occurrence releases its bindings and listeners.
- **SemanticThreadLayer** highlights the counterpart immediately and draws after a configurable delay, initially 250 ms. It observes active endpoints and their clipping containers, coalesces geometry reads in an animation frame, and ignores pointer input. An occluded endpoint produces a direction indicator. Explicit navigation can reveal it. Reduced motion disables the fade.
- **Folio** and Flint share rectangle clipping and cubic path generation. Folio retains its fragment geometry, horizontal routing and semantic link metadata. Flint uses the actual marker glyph and drawer entry, with a vertical curve and clipping for both scrollports. Native standoff range highlights continue to use the editor decoration system.
- **Availability** is controlled by the default-on `semanticDrawers` feature flag. Readers can independently switch threads and reciprocal highlights off in drawer settings.

## Qualification

All 60 tests across eight targeted suites passed. They exercise page ownership, direct and reverse navigation, nested and detached ghosts, retained editor identity, height preferences, keyboard and pointer feedback, restoration, Undo, manual persistence and Folio endpoint routing. A bounded-work test verifies that idle typing measures neither the linked nor the unrelated marker. A sustained hover measures the linked marker only. A separate registry case includes 1,000 unrelated anchors.

In Chrome, dragging the Footnotes handle grew the drawer from 200 to 270 pixels. Moving the document or the drawer scrollport updated the path. Covering the reference produced the directional indicator and revealing it restored the connection. The screenshot checks also hit-tested through the SVG and verified that reduced motion disabled the transition.

Folio's browser regression bound a BERT mention, drew its inspector thread, zoomed to 125% and swapped the leaves. The path endpoints stayed within the inspector heading and the highlighted mention after each change.

### Real Flint typing

Each run used a fresh Chrome profile, an in-memory native document and an open Footnotes drawer. The existing Flint benchmark dispatched 40 alternating insertions and deletions into the main text, then checked real character input and Undo. Times below are synchronous handler costs in milliseconds.

| Native document and run order | Previous drawer median / p95 | Semantic drawer median / p95 |
| --- | ---: | ---: |
| Michelangelo letter, previous first | 11.2 / 14.2 | 11.3 / 15.0 |
| The Masque of the Red Death, previous first | 32.7 / 37.4 | 34.1 / 59.4 |
| The Masque of the Red Death, semantic first | 31.5 / 35.2 | 30.8 / 36.9 |

All six runs restored the original text and recorded zero document snapshots, status reads, worker starts or service requests during typing. The larger fixture had 34 paragraphs and a 2,390-character editing target. Tail times varied between runs, including a 59.4 ms p95 in the first semantic run. These headless measurements describe handler cost on this machine. User-visible latency would require display-side measurement.

## Scope

Threads currently connect mounted presentations in the participating Footnotes and Ghosts surfaces. Filtered, virtualised or hidden counterparts can require explicit navigation before a line can be drawn. Cross-document transclusions can highlight the linked diamond, with SVG routing confined to the current drawer surface. Header and side drawers retain their existing layouts. Pinning, contextual footnote scopes and a tabbed Semantic Shelf are deferred.
