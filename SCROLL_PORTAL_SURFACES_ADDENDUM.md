# Scroll Portal Surfaces

## Behaviour before this change

Scroll displayed Flint’s Portal panels in a layer above the camera. A panel’s position and width belonged to a Portal cluster in a Document. The camera panned the Space underneath the panel. The Tether tool identified a Surface by an occurrence ID, which the panel lacked. Selecting another Document could also switch the Portal host.

## Recommended design

Create a first-class Portal Surface when the researcher uses Create Portal on a Block or Block Selection handle in Scroll. Place it beside the originating selection, in world coordinates. Its frame participates in camera movement, zoom, selection, dragging, resizing, stacking, Fit Space and the existing occurrence-based Tether tool. A frame Tether follows that particular placement. A logical Tether to a source Block or passage has its own identity.

Store a stable placement ID, world geometry and a reference to the owning Document and Portal definition in the Space. Multiple placements can share the same definition while keeping independent positions and Tethers. Reuse the editable whole-Block and read-only passage and Section projections and their existing source permissions.

Moving, resizing, removing and tethering are Space operations with spatial Undo and manual Save Space. Text editing uses the target Document’s normal Undo and manual Save. Creating a new definition can dirty both the Space and the owning Document. Creating a passage anchor may also require a source save. Removing a placement preserves its definition and other placements.

Offer Place in this Space for existing Portal definitions in the cluster manager. Preserve existing Flint layouts. If the owner, definition or target is unavailable, retain the placed frame and its Tethers and offer recovery or relinking.

## Acceptance

Create a Portal from a selection, tether it to a second Surface, pan and pinch, and select another Document. Save and reopen the Space and confirm the same placement, world geometry and Tether. Verify that editing through a whole-Block Portal reaches the original content, spatial Undo affects the arrangement, and ordinary typing performs no Vault discovery or whole-Document snapshots.

## Implementation and verification

Scroll now creates the placement as part of the existing Block, passage and contiguous Block Selection creation commands. The frame appears beside the source and uses the first available vertical gap. Select its arrow to start a Tether, then select the other Surface as the endpoint. For an existing definition, open **Portals**, choose a **Saved Portal**, and click **Place in this Space**.

**Save All** writes dirty sources and the arrangement. **Save Space** writes positions, sizes, z-order, Portal references and Tethers. **Save Source Document** writes the selected Portal’s target Document. An existing definition can occupy multiple Spaces. Relinking a placement changes only its reference. The separate **Relink definition from Portal reference** action changes the shared definition. [Surface storage](src/features/scrollspace/resource.ts) · [Portal actions](src/features/portals/flint-portals.tsx)

The default-enabled flag is `scrollPortalSurfaces`. Placing the first Portal upgrades that Space to schema version 7. Earlier Space files open with their existing schema. Scroll builds that only understand versions through 6 need an update to open a saved version 7 Space. [Manifest](src/features/scrollspace/manifest.ts)

The Chrome qualification used an isolated Vault and the production storage routes. It exercised creation from Block and selection handles, read-only passage and Section views, camera pan and pinch, moving and resizing, Tether creation, spatial Undo/Redo, and save/reopen. It also checked an off-screen Portal endpoint with its editor unmounted, recovery from a missing definition, text Undo through a relinked Portal, and saving an external target that had no paper in the Space. Typing through a live Portal caused zero repository snapshots, canonical boundary reads or network requests in the instrumented interval. The feature-disabled Scroll overlay and the Flint Portal browser workflow were checked separately. [Scroll browser qualification](scripts/qualify-scroll-portals.mjs) · [Flint browser qualification](scripts/qualify-flint-portals.mjs)

To repeat the Scroll qualification with Chrome and Playwright Core available, run `SPACE_LIFECYCLE_PROOF=scroll-portals node scripts/qualify-persistent-space.mjs`. Set `SCROLL_PORTAL_SURFACES=0` to check the earlier overlay behaviour.
