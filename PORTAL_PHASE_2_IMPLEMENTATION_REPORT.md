# Portal Phase 2 implementation report

Flint can create a live, read-only Portal from a passage or a contiguous sequence of sibling paragraphs. The source owns the text and its durable boundaries. The destination owns the Portal definition and cluster placement. Both are saved through their ordinary manual Document save flows. Existing whole-block Portals retain their editable projection and source-save action.

## Creating and carrying a reference

Select a passage in a supported Flint text editor, open its context menu, and choose **Create Portal from Selection**. **Copy Selection as Portal** puts a portable reference on the clipboard for **Paste Portal** in another Document. Select contiguous supported siblings with the block selection controls to create a Section Portal. The contextual workflow uses the existing cluster, title and placement conventions. Open the panel’s **Portal actions** to use **Open in Source** or relink a bounded reference. The default-enabled feature flag is `boundedPortals`. [Flint integration](src/features/portals/flint-portals.tsx) · [Context and portable codec](src/features/portals/context.ts)

| Running application | What the capture shows |
|---|---|
| ![Passage in its original Document](docs/qualification/portals-2/passage-created.png) | The selected year in its first Passage Portal. |
| ![Pasted passage](docs/qualification/portals-2/passage-pasted.png) | The corrected year as a live reference in another Document. |
| ![Sibling section](docs/qualification/portals-2/sibling-section.png) | A Section with two selected paragraphs. The following sibling is outside the Section. |
| ![Cold relocated passage](docs/qualification/portals-2/cold-relocated-passage.png) | The saved Portal resolves through source identity after the native source pair was renamed and the application restarted. |

## Target, ownership and recovery

A target retains its source Document, block and, where available, placement identity. A whole-block target has no scope and keeps its original version-1 portable representation. A scoped reference uses version 2. The decoder validates its shape and refuses unknown versions. A passage carries an anchor ID and a short diagnostic excerpt. A Section carries a parent block identity and 2–64 ordered durable placement identities. The serialized reference contains no editable copy of source content. [Target model](src/features/portals/model.ts) · [Resolution and clipping](src/features/portals/bounded.ts)

**Passages.** Creating the first reference to a range adds one source-owned linked annotation definition and one range segment in a canonical Undo transaction. Repeating the command for the same selection reuses its anchor. A read-only source can supply an existing anchor. Creating a missing anchor requires write access. Copying a newly anchored passage can therefore dirty the source even before anything is pasted. Saving only the destination leaves that source change unsaved.

Offsets use the editor’s cell coordinates, with whole-grapheme endpoints. Insertion before the range shifts it, insertion strictly inside expands it, and insertion exactly at an outside edge remains outside. Replacing part of the passage retains the replacement, including a correction to its final character. Removing all its text retires the segment. Undo can restore it. A passage requires a live definition and one unambiguous source-owned segment. A unique intact segment can follow a structural move. If a split cuts the segment in two, the panel exposes recovery. [Edit rebasing](src/interchange/ranges.ts)

**Quotations.** The excerpt helps identify a reference for a human. Equal quotations in different places never select a replacement automatically. A missing, deleted, divided or ambiguous boundary displays an unavailable state. The author can Undo the source change or copy a newly verified reference of the same kind and choose **Relink from Portal reference**. A renamed source resolves by verified identity within the vault.

**Sections.** Resolution starts at the original first placement, checks the same parent, and requires all original members to remain present in order through the original last placement. Supported siblings newly inserted between the boundaries join the projection. Siblings inserted before the first or after the last remain outside. Deletion, order reversal, parent divergence, an unsupported intervening block or an interval over 64 members makes it unavailable. Undo re-evaluates the interval. This conservative policy requires deliberate relinking when an original member disappears.

## Projection and input

A bounded Portal displays native selectable text runs with supported bold, italic and underline spans. It creates no nested editor. A passive event boundary prevents typing, paste and editing commands from reaching a source or destination editor through the panel. Embedded widgets and rich cross-block editing are outside the supported projections. Structural changes re-evaluate membership. Participating paragraphs observe their own text and annotations. A minimized Flint presentation suspends this display work. **Open in Source** resolves the current placement and selects the live range in the owning Flint occurrence. For a Section it selects its first paragraph. [Source navigation](src/application/document-application-capabilities.tsx)

## Qualification

The Chrome fixture creates a passage from the first of two identical quotations. It changes the year from 1506 to 1507 and inserts text before the anchor. It copies the reference into another Document, attempts typing and paste inside the panel, inserts a sibling inside a Section and undoes the insertion, deletes and restores a passage, deletes a Section boundary, reverses sibling order, and splits the passage. Finally it saves, renames the source file pair and opens the destination in a fresh application without an ordinary source tab. The read-only guard checks that the repository revision stays unchanged. [Browser scenario](scripts/qualify-bounded-portals.mjs) · [Browser results](docs/qualification/portals-2/bounded.json)

The Chrome fixture also verified read-only reuse of an existing source anchor, refusal to create one in a read-only source, rejection of a selection splitting 👩‍🔬, and acceptance of the complete grapheme. Removing just the linked definition made the panel unavailable and Undo restored it. The browser clicked **Open in Source** on a cross-document passage and checked the native selection at cells 27–31. The Section command selected the full first member. Splitting the paragraph before the passage preserved its segment. Splitting inside it showed recovery. A separate full run of the Phase 1A workflow passed contextual whole-block creation, literal ordinary paste, edit/Undo/Redo, separate source Save, dirty last-occurrence retention, synthetic IME commit and cold relocation. [Whole-block regression results](docs/qualification/portals-2/whole-block-regression.json)

Reproduce the bounded workflow with the following command. Omit `PORTAL_PHASE_2=1` to run the Phase 1A whole-block regression.

```sh
BENCHMARK_COMPACT=1 BENCHMARK_VAULT_SIZE=1000 BENCHMARK_SKIP_CPU_PROFILE=1 \
  BENCHMARK_SKIP_SCREENSHOT=1 PORTAL_PHASE_1A=1 PORTAL_PHASE_2=1 \
  BENCHMARK_OUTPUT=/tmp/portals-2 node scripts/benchmark-flint-typing-browser.mjs
```

Both TypeScript projects and the production client/server build passed. The expanded focused run passed all 90 tests across nine suites covering the Space codec/session, Portal model/context, Flint lifecycle, native workspace store, workspace opening, compact toolbar, structural performance and grapheme boundaries. The repository-wide run started during implementation and finished with **4,227 passed, 79 failed and 22 skipped**, plus one unhandled drop-handler exception. Its failures include four cases that subsequently passed in the focused run. Of the seven documented baseline failures, the Flint synchronous projection-disposal case now passes and the other six still fail. A separate isolated checkout of the starting commit reproduced eight additional failing assertions across Backlinks, presentation switching, native admission and Block history. Other full-suite failures have unestablished provenance. Exact identifiers, commands, affected areas and proposed investigations are in the [regression record](docs/qualification/scrollspace-2b/regressions.json).

## Next milestone

Keep these bounded views read-only. Before authorizing editable ranges, define which side owns insertion at each boundary, deletion across a boundary, split/merge, clipboard fragments, IME replacement and Undo across Documents. Exercise those rules using the real editor with duplicate occurrences, source permissions changing mid-command, and a source that moves or closes during composition. Physical IME and SQLite-backed cross-document save/reopen remain separate qualification work. [Related Scrollspace report](SCROLLSPACE_PHASE_2B_IMPLEMENTATION_REPORT.md)
