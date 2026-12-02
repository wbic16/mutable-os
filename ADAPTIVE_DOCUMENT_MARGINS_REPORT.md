# Adaptive Document Margins

The narrow writing surface in the Phase 3 Michelangelo letter came from Page padding. A 570-pixel unfurled paper inherited **145 pixels on each side** with both Liminal regions closed. The body had 212 pixels available. With adaptive margins enabled, the same paper gives the body **458 pixels**. A sample paragraph went from 322 to 150 pixels tall. [Original measurements](docs/qualification/tethers/margin-before.json) · [Current measurements](docs/qualification/tethers/margins.json)

| Before | After |
| --- | --- |
| ![Original letter with generous empty space around a narrow body](docs/qualification/tethers/margin-before.png) | ![Same letter and sticky note with the body occupying more of the paper](docs/qualification/tethers/margin-after.png) |

## Paper and body dimensions

Three widths matter here. Page padding gives the prose a typographical margin. A functional Liminal region contains the visible notes on one side of that Page. The dotted area outside the paper is ordinary Space in which other materials keep their authored positions. The old closed layout already had no functional grid columns. Its large typographical padding caused the narrow body. The revised Page uses 20 pixels of horizontal padding in this fixture. Left margin and Right margin independently open a functional Liminal region. An unfurled paper grows towards the side that was opened, using the displayed drawer extent. A note can remain in its Drawer or appear as a sticky without opening a paper margin. The surrounding Space retains its authored occurrence positions. Legacy authored margin relations and the minimap have separate layout rules. [Page and drawer layout](src/features/liminal/view.css) · [Margin controls](src/features/liminal/view.tsx)

The stored width continues to describe the paper with both optional regions closed. In the fixture the paper begins at world coordinates (−120, −40). Opening a default drawer adds 250 world units. The table gives world units at 100% zoom. The last column measures the same multiline paragraph in each state. [Browser measurements](docs/qualification/tethers/margins.json)

| Unfurled letter | Paper width | Body width | Body left in Space | Paragraph height |
| --- | ---: | ---: | ---: | ---: |
| Both closed | 570 | 458 | −62 | 150 |
| Left open | 820 | 458 | −62 | 150 |
| Right open | 820 | 458 | −62 | 150 |
| Both open | 1,070 | 458 | −62 | 150 |
| Both closed again | 570 | 458 | −62 | 150 |

| Right region only | Both regions |
| --- | --- |
| ![The right note drawer extends the paper while the sticky remains in place](docs/qualification/tethers/margin-right.png) | ![The same letter with both functional margins open](docs/qualification/tethers/margins-both.png) |

These before-and-after and expanded-region images were captured in the running application. The right drawer extends behind the nearby sticky because the sticky keeps its authored position and stacking order.

The largest open extent on each side sets the external bounds of a multipage paper. Placement, fit, culling and surface endpoints use those bounds. Each Page lays out its own visible regions. Dragging and resizing continue to update the authored origin and closed-paper width. Opening or closing a margin is a presentation action. The browser checked both the repository revision and the saved source bytes around these controls. [Spatial bounds](src/features/scrollspace/populated.tsx) · [Browser assertions](scripts/qualify-tethers.mjs)

No data migration is required. Old Space files already store the closed paper width. Expanding a side changes the measured external footprint used by fit, visibility and endpoint placement. It leaves the authored width, Page contents and anchored note definitions intact. Independently opening the two regions on a paper with a negative origin kept the body at world X = −62 throughout.

## Endpoint contact and virtualisation

In the two-letter Space, the browser compared the SVG endpoints with native range rectangles in each mounted occurrence. Opening a functional margin preserved the two screen contact points, at approximately (450, 471) and (971, 467). Resizing the first paper moved its contact to X = 498. Changing its font moved the contact to X = 387. Both endpoints still touched their selected text after every change. A common pan and zoom moved the screen positions, and returning from overview restored both starting points. The recorded error is the distance from the painted endpoint to the nearest selected-text rectangle. [Measured coordinates](docs/qualification/tethers/endpoint-contact.json)

The Space feeds its expanded paper bounds to the existing culler. Mounted passages share editor range geometry, and paper-local fragments can be projected through the current camera. Culling releases the corresponding passage observers and restoration measures the newly mounted ranges. In the 100-connection fixture, returning to the original papers measured two endpoints, used four Tether element reads and restored the original five projections. [Culling and reveal counters](docs/qualification/tethers/performance-matrix.json) · [Endpoint cache](src/features/scrollspace/tether-geometry.ts)

## Constrained papers and Flint

At a constrained width of 570, the paper stayed 570 pixels wide. The side region stacked below the prose and the body retained 458 pixels. In ordinary Flint the browser opened each side independently, closed both, then opened the existing note through its Liminal marker. The marker still reached the canonical Drawer entry. [Flint navigation](docs/qualification/tethers/navigation.json)

Resizing the unfurled paper from 570 to 660 grew the body from 458 to 548. Opening the right region grew that paper to 910 and kept the body at 548. At 80% zoom the body measured 438.4 screen pixels and kept the same wrapping. The existing spatial-marginalia browser run also passed note association, width and height changes, and Drawer editing while the spatial occurrence was culled. [Measurements](docs/qualification/tethers/margins.json) · [Existing qualification workflow](scripts/qualify-spatial-notes.mjs)

The feature flag is `adaptiveDocumentMargins` and defaults on. Existing Space files retain their authored geometry when opened. The companion Phase 4 qualification exercises the same negative-coordinate paper, a resource card, an attached sticky and a labelled Tether. [Phase 4 report](SCROLLSPACE_PHASE_4_TETHERS_IMPLEMENTATION_REPORT.md)
