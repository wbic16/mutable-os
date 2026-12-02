# Scroll UI refinement

Scroll now gives the canvas all the space between a 46 px application header and a 32 px navigation bar. Including the 30 px window title bar, permanent chrome measured **108 px** at 1700 × 900. The inspector starts closed. To load a Document in a blank Space, choose **Add Document from Vault** on the canvas, enter words from its title or path, then choose **Add as Scroll**. The Library offers the same picker and opens it in the current Space. Dragging a search result onto the canvas also places it at the drop point.

## Before and after

The screenshots show the same Bologna letter in the running application. The first pair uses the same window and camera dimensions. The remaining views use the maximized window or the indicated compact size.

| Previous shell | Default workspace |
| --- | --- |
| ![Bologna letter beneath the previous stacked toolbars](docs/qualification/scroll-ui/00-before.png) | ![Bologna letter with floating tools and bottom navigation](docs/qualification/scroll-ui/01-workspace.png) |
| **Scissors at a paragraph boundary** | **Resource inspector** |
| ![Selected cut boundary with the Scissors tool active](docs/qualification/scroll-ui/02-scissors.png) | ![Right-hand inspector with the letter and its placement actions](docs/qualification/scroll-ui/03-inspector.png) |
| **Save options** | **Grid settings** |
| ![Split Save control and its four commands](docs/qualification/scroll-ui/04-save.png) | ![Grid style and snap checkbox in the bottom bar](docs/qualification/scroll-ui/05-grid.png) |
| **Overview** | **Reading mode** |
| ![Structural map of the letter and representation settings](docs/qualification/scroll-ui/06-overview.png) | ![Letter with spatial editing furniture hidden](docs/qualification/scroll-ui/07-reading.png) |
| **Two Sections from one Document** | **1024 × 768 desktop** |
| ![Severed Sections with a shared cut boundary](docs/qualification/scroll-ui/08-fragments.png) | ![Compact workspace with the inspector open](docs/qualification/scroll-ui/09-compact.png) |

## Command relocation

| Existing command or control | Current location |
| --- | --- |
| Select an open Space, edit its filename, Close Space | Space name menu in the header. Library still creates and opens Spaces. |
| Library and Trails | Header. The Trail library retains its own manual saves. |
| Arrangement Undo and Redo | Header arrows, or the workspace menu in narrow windows. The existing keyboard commands retain their source or spatial context. |
| Save All, Save Space, Save Source Document, Save All Sources | The main **Save** button runs Save All. Its arrow opens all four commands. The adjacent indicator reports dirty, saving and failed states. |
| Scissors, Composition, Tether | Floating left palette. Cut instructions and tether endpoint prompts appear in the status bar. The Composition panel retains section, junction, sequence and magnetic attraction controls. |
| Mark source and sticky notes | Bookmark and note buttons on the palette. Passage actions remain available in the native editor context menu. |
| Tethers, Connections, Resources, Surfaces | Inspector panel selectors. A surface’s ellipsis opens its contextual actions, including **Inspect surface**. |
| Open or Switch to Flint, Return to Scroll, surface actions | Selection bar at the lower-left of the canvas and its **More selection actions** menu. Selected Tethers have endpoint navigation. |
| Grid style and snapping | Bottom-bar grid button. Dots, Graph and Plain remain independent of Snap. |
| Coordinates, zoom, reset, fit and Return to Editing | Bottom bar. **Fit** contains Fit Width, Fit Document and Fit Space. |
| Map view and semantic layers | **Overview** at the lower right opens the existing representation and layer controls. |
| Reading mode and palette visibility | Workspace menu. Reading mode also provides an **Exit reading mode** button in the status bar. |

## Implementation and ownership

The shell uses the existing Scroll icon and Tabler outline icons. Warm paper and canvas colours, forest-green controls, muted brass accents, fine selection outlines and a quieter dot grid distinguish the work surface from its controls. Block handles become prominent on hover, focus, selection and during composition. Native Document typography stays with each source.

Shared action buttons, keyboard-accessible disclosures, grid controls and local layout preferences live in [shell-controls.tsx](src/features/scrollspace/shell-controls.tsx). [The application shell](src/features/scrollspace/application.tsx) owns the header, file actions and save status. [The populated workspace](src/features/scrollspace/populated.tsx) places tools and panels outside the camera transform. Composition, Tether and research controls delegate to their existing desks. The visual rules are scoped in [scrollspace.css](src/features/scrollspace/scrollspace.css).

Pan and temporary Space-drag use the existing camera gesture handler. Native text input keeps the Space key. Escape dismisses a disclosure and restores its trigger, or cancels the active spatial operation. Reading mode uses the same mounted Document renderer. Inspector panel, inspector visibility, palette visibility and Overview visibility use browser-local presentation preferences. Grid and snap continue to belong to the Space. Opening these panels creates no source edit or spatial history entry.

## Qualification

- Chrome exercised the default layout, all inspector panels, menu dismissal, reading mode and camera restoration, Space-drag over paper, zoom-independent controls, grid Undo, fit, and explicit map representations. It cut a Document, undid and redid the cut, saved the arrangement, connected the Sections, typed in native text, saved the source separately, and opened it in Flint. [UI workflow](scripts/qualify-scroll-ui.mjs) · [Recorded dimensions and results](docs/qualification/scroll-ui/results.json)
- The composition workflow verified pointer-release magnetic joining, Alt suppression, separation hysteresis, alignment after text growth, spatial Undo, junctions, cut provenance and unchanged source bytes across spatial edits. The research workflow verified shared Waypoints, source relocation, missing-marker recovery, synoptic Traversal and independent saves. With 100 additional distant Documents and visits, native editing still used 13 editors across two mounted occurrences, with zero summary inventories, target resolutions, repository snapshots or API requests. [Composition workflow](scripts/qualify-composition.mjs) · [Research workflow](scripts/qualify-scroll-research.mjs)
- TypeScript checking, the production client build and 119 regression tests across 19 files passed. These included 69 focused Scroll, Portal, Canvas, save and input tests plus 50 spatial and passive-rendering tests. Two legacy in-tab Save tests explicitly select that presentation. The spatial flag fixture disables the independent Textual presentation so it can exercise both Canvas and Spatial being off. The browser workflow exercises the default independent Scroll application.
- Chrome opened a version 1 Space without changing its bytes and wrote version 2 on explicit Save. It also verified source relocation, missing-source feedback, IME during camera movement, and partial Save All failure with the successful source save preserved. Across six fixtures with 1, 10 and 100 surfaces using shared or distinct sources, typing kept eight paragraph editors mounted and triggered zero additional visibility passes, snapshots or network requests. [Populated Space workflow](scripts/qualify-populated-space.mjs)
- In the active imported Cavern, Chrome displayed the first 100 of 2,323 Documents in 118 ms, found the Bologna letter by filename, opened it as an editable scroll and refreshed successfully. The earlier placement path spent about 57 seconds on full Vault discovery. After switching explicit file selections to native verified Open, a search for “Leonardo and the Sforza Court” returned three candidates. Chrome opened *Leonardo da Vinci at Ludovico Sforza’s Court* as editable text in 619 ms from click, with one selected-file Open and zero full discovery requests. Saved Spaces still resolve their references by canonical identity, including after relocation.

## Scope and limits

Overview exposes the existing structural and semantic maps and their layers. A separate geometric minimap would need a new renderer. Inspector preferences apply to this browser profile, and reading mode is temporary. Qualification used a native letter and disposable copies for edit and save tests. The live-Cavern check used an unsaved arrangement.
