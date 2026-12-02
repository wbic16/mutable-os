import {portalCreationFeature} from '../features/portals/context';
import {createPersistentSpaceFeature} from '../features/scrollspace/application';
import {createPivotFeature} from '../features/pivot';
import { createQuillFeature, type QuillPresentationHost } from './quill';
import { createTeiImportFeature } from '../features/tei-import';
import {createTextualPresentationFeature} from './textual-presentation-contributions';
import {createDialecticFeature} from '../features/dialectic';
import {createCardexFeature} from './cardex';
import {createAutocompleteFeature} from '../features/autocomplete';
import { createDesktopPlaceholderFeature } from './desktop-applications';
import { createThesisFeature } from './thesis';
import { createFolioFeature } from "./folio";
import { createPhosphorFeature } from "./phosphor";
import { FormattedDocumentView } from "../features/document-formats/view";
import { createFlintFeature } from "../features/flint";
import { documentApplicationCapabilities } from "./document-application-capabilities";
import { createThreeDObjectFeature } from "../features/three-d-object";
import { createCanvasCounterFeature } from "../features/canvas-counter";
import { createAnchorRelationshipsFeature } from "../features/anchor-relationships";
import { anchorCapabilities } from "./anchor-capabilities";
import { createCompactDocumentFeature } from "../features/compact-document";
import { presentationCapabilities } from "./presentation-capabilities";
import { createEntityReferencesFeature } from "../features/entity-references";
import { annotationCapabilities } from "./annotation-capabilities";
import type { ReactiveEditor } from "../reactive-editor/editor";
import { registerCoreViews } from "../rendering/register-core-views";
import { createGroupingFeature } from "../features/grouping";
import { textOperationCapabilities } from "./text-operation-capabilities";
import { createTimerFeature } from "../features/timer";
import { blockFeatureCapabilities } from "./feature-capabilities";

export function registerApplicationViews(editor: ReactiveEditor, presentation?: QuillPresentationHost): void {
  if (editor.features.teiImport) editor.featureHost.activate(createTeiImportFeature(editor));
  if(editor.features.applicationPresentations)editor.featureHost.activate(createTextualPresentationFeature(editor));
  // Temporary legacy assembly: unmigrated views/commands retain their existing path.
  registerCoreViews(editor, editor.features.documentFormats ? FormattedDocumentView : undefined);
  // Retain readability of saved placeholder windows even when shortcuts are off.
  editor.featureHost.activate(createDesktopPlaceholderFeature(editor));
  if (editor.features.scrollspace && editor.features.persistentScrollspace && editor.features.nativeDocumentPersistence && editor.documentSessions) editor.featureHost.activate(createPersistentSpaceFeature(editor));
  if (editor.features.cardex) editor.featureHost.activate(createCardexFeature(editor));
  if (editor.features.thesis) editor.featureHost.activate(createThesisFeature(editor));
  if (editor.features.dialectic) editor.featureHost.activate(createDialecticFeature(editor));
  if (editor.features.folioSemanticReading) editor.featureHost.activate(createFolioFeature(editor));
  if (editor.features.phosphor) editor.featureHost.activate(createPhosphorFeature(editor));
  if (editor.features.quill) editor.featureHost.activate(createQuillFeature(editor, presentation));
  const portalHostEnabled = editor.features.flint || (editor.features.populatedSpaces && editor.features.scrollPortals);
  if (portalHostEnabled && editor.features.flintPortals && editor.features.contextualPortals) editor.featureHost.activate(portalCreationFeature(editor));
  if (editor.features.flint) editor.featureHost.activate(createFlintFeature(scope => documentApplicationCapabilities(editor, scope), editor.features.flintMaterialChrome, editor.features.flintProbe, editor.features.flintSpatialGraph, editor.features.flintLogo, editor.features.flintCompactShell));
  if (editor.features.threeDObjects) editor.featureHost.activate(createThreeDObjectFeature(scope => blockFeatureCapabilities(editor, scope)));
  if (editor.features.anchorRelationships) editor.featureHost.activate(createAnchorRelationshipsFeature(scope => anchorCapabilities(editor, scope)));
  if (editor.features.canvasWorkspace) editor.featureHost.activate(createCanvasCounterFeature(scope => blockFeatureCapabilities(editor, scope)));
  if (editor.features.compactDocumentMode) editor.featureHost.activate(createCompactDocumentFeature(scope => presentationCapabilities(editor, scope)));
  if (editor.features.entityReferences) editor.featureHost.activate(createEntityReferencesFeature(scope => annotationCapabilities(editor, scope)));
  if (editor.features.semanticPivot && editor.features.entityReferences) editor.featureHost.activate(createPivotFeature(editor));
  if (editor.features.autocompleteWorkstation && editor.features.entityReferences) editor.featureHost.activate(createAutocompleteFeature(editor));
  if (editor.features.grouping) editor.featureHost.activate(createGroupingFeature(scope => textOperationCapabilities(editor, scope)));
  if (editor.features.timer) editor.featureHost.activate(createTimerFeature(scope => blockFeatureCapabilities(editor, scope)));
}
