# Finite note surfaces and pagination

1 December 2026 · Scrollspace Phase 3

**Whole paragraphs can already flow across editable leaves. A paragraph taller than one leaf opens unfurled.** Five authored paragraphs in the browser fixture occupied four writing faces. Turning the first leaf exposed the next part of the same note. Zooming the Space left the face count unchanged. The single-paragraph case requires a different editor capability, described below. [Browser results](docs/qualification/spatial-marginalia/interactions.json)

## What the author sees

The Surface Inspector controls width, leaf height and continuation. **Cascading leaves** shows an offset paper stack, a current leaf count and previous/next buttons. **Front and back** uses the same logical sequence, labelled front 1, reverse 1, front 2, reverse 2. **First front** returns to the start. Focusing a mounted paragraph reveals its face. An author can also choose **Unfurl** to work across the whole note and **Read leaves** to return. The Space camera supplies the scrollport.

| Cascading leaves | First leaf, front | First leaf, reverse |
|---|---|---|
| ![Cascading leaves of the five-paragraph note](docs/qualification/spatial-marginalia/04-cascading.png) | ![The first front displays the author's opening question](docs/qualification/spatial-marginalia/05-front.png) | ![Turning the same leaf reveals the following paragraph](docs/qualification/spatial-marginalia/06-reverse.png) |

## Layout and authorship

The native editor mounts a single note occurrence with its authored root paragraph and children. Enter inside the spatial root places the continuation inside that note. Enter in an ordinary continuation paragraph uses the normal sibling command. This distinction matters because the root itself occupies an entry in a Semantic Drawer. A neighbouring Drawer entry has its own identity. An authored Enter changes source history. Changing width or height and deriving new breaks leaves the source text and placement identities intact. [Input gateway](src/input/gateway.ts) · [Canonical split command](src/block-tree/commands.ts)

A leaf consists of consecutive whole block keys and their intrinsic top and bottom coordinates. The layout pass reads the native paragraph boxes in logical order and packs them into the available writing height, accounting for spacing. Two nested clips show just the current block group and translate its existing editor into place. The remaining aperture can be blank when the next paragraph fits only on a fresh face. Paper chrome reserves 84 world pixels of the authored height. The uniform camera transform cancels when measurements are converted back to local coordinates. A leaf turn changes only view state. In-session bookmarks use a canonical block identity to survive occurrence release and re-admission. [Leaf renderer](src/features/scrollspace/sticky-leaves.tsx)

The finite path accepts a root standoff paragraph with at most 63 direct simple standoff children and no additional owned relations on those rows. It measures rich text using its rendered size. An oversized row, an unsupported block or relation, deeper nesting, or the row limit selects the full native editor. The footer reports the unfurled state and the paper grows with its contents. Shrinking the content or enlarging the leaf can restore finite layout. In Chrome, inserting a long paragraph containing a joined emoji and Hebrew text triggered this fallback, and source Undo restored the finite leaves. This exercised mixed text preservation in a single editor. Bidirectional caret traversal across a fragment boundary is still unqualified. [Qualification workflow](scripts/qualify-spatial-notes.mjs)

## What Folio, Spread and Reversible Blocks contribute

| Existing capability | Use in spatial notes |
|---|---|
| Folio readers can present the same canonical children through a different surface. | A note uses the existing retained session and native block outlet. Its finite view supplies layout around that outlet. |
| Spread and Leaf Blocks address authored occupants, physical sides, focus and bindings. | Logical reading order and physical presentation can vary independently. Generating authored Leaf Blocks for every measured break would turn a resize into a source edit. |
| Reversible Blocks support face navigation, native selections and focus memories for existing front/reverse occupants. | The note follows the face-navigation convention and retains the focused logical paragraph when repacking. Its faces are calculated from measured content, so it has no canonical reverse-side child or per-face editor. |

The directly shared pieces are the block outlet, mount registry, canonical commands and retained-session focus machinery. The block-boundary packer is new. [Folio manifestation](src/rendering/folio-manifestation.tsx) · [Spreads and leaves](src/rendering/spread-block.tsx) · [Reversible surfaces](src/rendering/reversible-surface.tsx)

## Selection, clipboard and composition

Within one paragraph, typing, selection, inline paste and Undo use the same mount and canonical positions in either presentation. The browser selected “What”, copied it into an event clipboard, pasted “Which”, then checked Undo and Redo. The test exercises the application clipboard handlers. Moving entire blocks through the sticky root could replace the Drawer entry or place content beside it. The clipboard routes that case to an authored continuation paragraph or the source Drawer. For selections spanning several faces, **Unfurl** exposes the complete native editing surface. Native drag selection and OS clipboard interoperation across physically separate faces remain outside this qualification. [Clipboard routing](src/runtime/mutable-clipboard.ts) · [Interaction evidence](docs/qualification/spatial-marginalia/interactions.json)

During composition the camera retains the active occurrence, manual face turns are disabled and remeasurement waits for composition to end. Chromium's IME protocol set provisional text, panned away, committed the text and verified that the mount could then be released. The run used a simulated composition. Physical input-method candidates, platform-specific keyboard navigation and mobile selection handles still need device testing. [Lifecycle evidence](docs/qualification/spatial-marginalia/lifecycle.json)

## Reflow cost

Block mounts, intrinsic resize, font completion and leaf-height changes invalidate layout. Invalidations share one animation-frame task. A change that leaves paragraph dimensions intact needs no pagination pass. A dimensional change repacks the eligible note and follows the focused paragraph, or the first surviving block of the previous face. The 64-row bound makes this cost explicit. A future implementation could cache breaks up to the affected block and stop at the first converged suffix if profiling shows significant cost for supported notes.

In the 1/10/100 occurrence comparison, the source and the note each received 40 alternating edits per condition. All six runs restored the original text and incurred zero pagination passes and zero measured note rows during the input sequence. Fit-changing edits are covered separately by the five-paragraph and oversized cases. The measurements describe the browser fixture and its content. [Raw work counts and handler timings](docs/qualification/spatial-marginalia/typing-matrix.json)

## Continuous paragraph fragmentation

**Recommendation. Keep unfurled native editing for an oversized paragraph.** The existing mount has one focus element, one native selection and one mapping from DOM cells to canonical paragraph offsets. Folio and Reversible Blocks arrange existing occupants. They supply no fragment-aware mapping for two editable DOM slices of the same paragraph. A CSS crop through a wrapped line would hide the caret or composition range. Creating two independently editable copies would introduce conflicting caret ownership, selection direction, standoff geometry and clipboard ordering.

A future implementation needs these capabilities before enabling fragmented editing:

1. A line/fragment map keyed by paragraph identity and intrinsic layout revision, with grapheme-safe boundaries, bidi visual order and explicit caret affinity at a shared edge.
2. One authoritative input and composition owner. Hit testing, arrow movement, native range capture and restoration must map each physical fragment to the same logical selection, including backwards selections and edits that remove the current face.
3. Shared annotation geometry and clipboard serialization over canonical offsets. Cross-face copy, cut, paste and Undo/Redo must preserve single-paragraph identity, standoff segments and the selection direction.
4. Incremental invalidation for wrapping, font changes, embedded atoms, source edits and resize. Test against mixed direction text, joined emoji, long annotations, physical IMEs and external edits while a face is visible.

A read-only line-fragment prototype paired with the existing unfurled editor would let the project validate line mapping and bidi hit testing separately. Phase 3 ships the native unfurled fallback for the entire oversized paragraph. [Spatial Marginalia implementation and screenshots](SCROLLSPACE_PHASE_3_SPATIAL_MARGINALIA_REPORT.md)
