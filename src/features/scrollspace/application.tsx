import { IconArrowBackUp, IconArrowForwardUp, IconBook, IconRoute, IconDeviceFloppy, IconChevronDown, IconLayoutSidebarRight, IconDots, IconLayoutGrid } from '@tabler/icons-solidjs';
import scrollIcon from '../../assets/desktop-icons/scrollspace.png';
import { Action, Disclosure, GridSettings, createScrollChrome } from './shell-controls';
import { researchController } from './research/controller';
import { TrailPanel } from './research/panel';
import { editorInputBoundary } from '../../runtime/editor-input';
import { dispatchEditorSave } from '../../input/editor-global-input';
import { createStore, reconcile } from 'solid-js/store';
import { createSignal, createMemo, createEffect, mapArray, For, Show, onCleanup, onMount, untrack } from 'solid-js';
import type { ReactiveEditor } from '../../reactive-editor/editor';
import type { CodexFeature } from '../../feature-api';
import { applicationKey } from '../../feature-api/application-presentation';
import {
  applicationPresentations,
  RegisteredApplicationView,
  originPresentationHost,
} from '../../application/application-presentations';
import { documentApplicationPorts } from '../../application/document-application-ports';
import { openDesktopWindow } from '../../application/desktop-applications';
import { createDocumentSave } from '../../application/document-save';
import { vaultPath, vaultContains, vaultLeaf, type VaultLocation, type VaultDiscovery } from '../../application/document-vault';
import { nativeDocumentSession } from '../../persistence/native-session';
import { RetainedDocumentHost } from '../../rendering/retained-document-view';
import { TransientDocumentView, type DocumentViewBookmark } from '../../rendering/transient-document-view';
import { useManagedWindowOwner } from '../../rendering/window-manager';
import { FlintPortals, type PortalHost, type SpatialPortal } from '../portals/flint-portals';
import { portalBlockChoices, documentPortalLibrary, type PortalDefinition } from '../portals/model';
import { portalStart, boundedMembers, boundedText } from '../portals/bounded';
import { PopulatedSpace, spaceViewState } from './populated';
import { newSpace, isSpaceFilename, type SpaceResource } from './manifest';
import { readSpace, listSpaces, spaceSession, type SpaceListing, type SpaceSession } from './resource';

type OpenRequest = {
  vaultRoot?: string;
  documentId?: string;
  location?: VaultLocation;
  originSession?: string;
  transfer?: boolean;
};
type Tab = { localOrigin?:string; view?:ReturnType<typeof spaceViewState>; selectedId?: string; space: SpaceSession; root: string; bookmark?: DocumentViewBookmark };
type Instance = { nodeKey: string; windowId?: string };
const key = applicationKey<Instance>('scrollspace');
const locationOf = (path: string): VaultLocation => {
  const at = path.lastIndexOf('/');
  return { folder: at < 0 ? '.' : path.slice(0, at), filename: vaultLeaf(path.slice(at + 1)) };
};

export function createPersistentSpaceFeature(editor: ReactiveEditor): CodexFeature {
  return {
    id: 'scrollspace',
    activate(scope) {
      const native = nativeDocumentSession(editor);
      const [tabs, setTabs] = createSignal<Tab[]>([]),
        [active, select] = createSignal<Tab>();
      const [listing, listed] = createSignal<SpaceListing[]>([]),
        [message, notify] = createSignal('');
      const [choice, choose] = createSignal<string>(),
        [instances, mounted] = createSignal<Instance[]>([]);
      const [browsing, browse] = createSignal(false);
      const [sources, setSources] = createSignal<VaultDiscovery['documents']>();
      const [libraryRoot, setLibraryRoot] = createSignal('.');
      const flint = () =>
        documentApplicationPorts(editor)
          .ports()
          .filter((p) => p.applicationId === 'flint');
      const flintPort = (id?: string) =>
        flint().find((p) => id && p.application.activeDocumentId?.() === id) ?? flint()[0];
      const rootFor = (id?: string) => flintPort(id)?.application.vault?.state()?.root ?? active()?.root ?? libraryRoot();
      const desktop = () => [...editor.projections.values()][0];
      const life = new AbortController();
      scope.own(() => life.abort());
      if (typeof window !== 'undefined') {
        const unload = (e: BeforeUnloadEvent) => {
          if (tabs().some((t) => t.space.dirty()) || research?.dirty()) {
            e.preventDefault();
            e.returnValue = '';
          }
        };
        window.addEventListener('beforeunload', unload);
        scope.own(() => window.removeEventListener('beforeunload', unload));
      }
      const [transfer, setTransfer] = createSignal<{ origin: string; id: string; bookmark?: DocumentViewBookmark }>();
      let openGeneration = 0, listingGeneration = 0;
      const [selectionVersion, selectionChanged] = createSignal(0);
      const activeOccurrence = (tab: Tab) => {
        selectionVersion();
        const m = tab.space.state();
        return m.surfaces.find(s=>s.id===tab.selectedId) ?? m.surfaces.find(s=>s.id===m.principalOccurrenceId) ?? m.surfaces[0];
      };
      const slot = (tab: Tab) => editor.features.populatedSpaces ? activeOccurrence(tab)?.id : tab.space.state().spaceId;
      const sourceRef = (tab: Tab) => {
        const m = tab.space.state();
        return m.resources.find((ref) => ref.ref === activeOccurrence(tab)?.ref);
      };
      const sourceId = (tab: Tab) => sourceRef(tab)?.resourceId;
      function checkInteraction() {
        const current = active();
        const session =
          current &&
          editor.documentSessions?.sessions().find((s) => s.host.slotKey === slot(current));
        if (session) editor.documentSessions!.presentations.check(session);
      }
      function selectTab(tab: Tab | undefined) {
        checkInteraction();
        if (transfer() && (!tab || sourceId(tab)!==transfer()?.id)) setTransfer(undefined);
        select(tab);
        choose(undefined);
        browse(false);
        notify('');
        ++openGeneration;
      }
      function add(tab: Tab) {
        ++openGeneration;
        checkInteraction();
        setTabs([...tabs(), tab]);
        select(tab);
        choose(undefined);
        browse(false);
        notify('');
      }
      function create(id: string, root = rootFor(id), bookmark?: DocumentViewBookmark, source?: VaultDiscovery['documents'][number]) {
        const location = native.location(id) ?? source?.location;
        const doc = flintPort(id)
          ?.application.documents()
          .find((d) => d.id === id);
        const title = source?.title || doc?.title || location?.filename || 'Document';
        add({
          space: spaceSession(newSpace(title + ' Space', id, location && vaultPath(location))),
          root,
          bookmark,
          localOrigin:source?undefined:id,
        });
      }
      async function refresh(root: string, current: () => boolean = () => true) {
        const request = ++listingGeneration;
        setSources(undefined);
        const rows = await listSpaces(root, life.signal);
        if (request === listingGeneration && current() && !life.signal.aborted) listed(rows);
        return rows;
      }
      async function openFile(
        location: VaultLocation,
        root: string,
        rows: SpaceListing[],
        current: () => boolean,
      ) {
        const file = await readSpace(location, life.signal);
        if (!current() || life.signal.aborted) return;
        if(!editor.features.populatedSpaces && (file.manifest.surfaces.length>1 ||
          file.manifest.surfaces.some(s=>s.type!=='document-scroll' || s.presentation?.mode==='constrained')))
          throw Error('Enable populated Spaces to open this arrangement.');
        const id = file.manifest.spaceId;
        if (rows.filter((row) => row.spaceId === id).length > 1)
          throw Error('Duplicate Space identity. Resolve the duplicate files before opening.');
        const live = tabs().find((t) => t.space.state().spaceId === id);
        if (live) {
          if (vaultPath(live.space.binding()?.location ?? location) !== vaultPath(location))
            throw Error('A different file with this Space identity is already open.');
          selectTab(live);
          return;
        }
        add({ space: spaceSession(file.manifest, file), root });
      }
      async function launch(args: OpenRequest = {}) {
        const generation = ++openGeneration,
          current = () => openGeneration === generation && !life.signal.aborted;
        const preferredRoot = args.vaultRoot ?? flintPort(args.documentId)?.application.vault?.state()?.root;
        const origin =
          args.originSession && editor.documentSessions?.sessions().find((s) => s.id === args.originSession);
        const focused = [editor.focus.state.focusedKey, editor.focus.state.lastFocusedKey].find(k=>k && origin && origin.projection.node(k));
        const point = origin && focused ? origin.projection.node(focused) : undefined;
        const bookmark = point
          ? {
              placement: point.placementKey,
              version: editor.repository.state.contents[point.contentKey].revision,
              inline: editor.mounts.get(point.key)?.captureInlineSelection?.(),
            }
          : undefined;
        if (origin) editor.documentSessions!.presentations.check(origin);
        if (args.transfer && origin && args.documentId) setTransfer({origin:origin.id,id:args.documentId,bookmark});
        else if (!args.location || !choice()) setTransfer(undefined);
        openDesktopWindow(
          editor,
          desktop().viewId,
          { id: 'scrollspace', name: 'Scroll' },
          { type: 'scrollspace-application-block' },
          {
            w: Math.min(1150, Math.max(320, window.innerWidth - 90)),
            h: Math.min(830, Math.max(280, window.innerHeight - 120)),
          },
        );
        if (!args.location && !args.documentId && active()) return;
        browse(true);
        choose(args.documentId);
        notify('Opening Space library…');
        listed([]);
        try {
          const root = preferredRoot ?? await native.defaultVault(life.signal) ?? '.';
          if (!current()) return;
          setLibraryRoot(root);
          const rows = await refresh(root, current);
          if (!current()) return;
          if (args.location) {
            await openFile(args.location, root, rows, current);
            return;
          }
          if (args.documentId) {
            const id = args.documentId,
              matches = rows.filter((r) => r.sourceId === id);
            const live = tabs().filter(t=>{
              const m=t.space.state(),p=m.surfaces.find(s=>s.id===m.principalOccurrenceId);
              return m.resources.find(r=>r.ref===p?.ref)?.resourceId===id;
            });
            const ids = new Set([
              ...matches.map((r) => r.spaceId),
              ...live.map((t) => t.space.state().spaceId),
            ]);
            if (!ids.size) {
              create(id, root, bookmark);
              return;
            }
            if (ids.size === 1 && matches.length <= 1) {
              if (live[0]) {
                const tab=live[0], principal=tab.space.state().principalOccurrenceId;
                if(sourceId(tab)!==id && principal){tab.selectedId=principal;selectionChanged(n=>n+1);}
                selectTab(tab);
              }
              else await openFile(matches[0].location, root, rows, current);
              return;
            }
          }
          notify('');
        } catch (e) {
          if (current()) notify(String(e));
        }
      }
      const run = (fn: () => unknown) => {
        try {
          void Promise.resolve(fn()).catch((e) => notify(String(e)));
        } catch (e) {
          notify(String(e));
        }
      };
      const research=editor.features.researchNavigation ? researchController(editor,{
        root:id=>id?rootFor(id):active()?.root??libraryRoot(),activeSpace:()=>active()?.space.state(),
        openWindow:(documentId,vaultRoot)=>launch({documentId,vaultRoot}),
        openSpace:(m,root)=>add({space:spaceSession(m),root}),notify,
      }) : undefined;
      if(research)scope.own(research.dispose);
      scope.own(
        editor.commandRegistry.register(
          {
            id: 'scrollspace.open',
            label: 'Open Scroll',
            canExecute: () => !!editor.documentSessions,
            execute: ({ args }) => launch((args ?? {}) as OpenRequest),
          },
          scope.owner,
        ),
      );
      const registry = applicationPresentations(editor);
      if (editor.features.applicationPresentations) {
        scope.own(
          registry.registerApplication(key, {
            name: 'Scroll',
            instances,
            key: (i) => i.nodeKey,
            windowId: (i) => i.windowId,
            open: () => launch(),
          }),
        );
        scope.own(
          registry.registerPresentation(key, {
            id: 'scrollspace.desktop',
            workspace: 'desktop',
            default: true,
            interaction: 'exclusive-instance',
            view: (p) => <Shell instance={p.instance} />,
          }),
        );
      }
      async function resolve(tab: Tab, signal: AbortSignal, ref = sourceRef(tab), discover = () => native.discoverVault(tab.root, signal)) {
        if (!ref) return;
        const id = ref.resourceId;
        const boundary = () => editor.repository.readCanonicalResourceBoundary(id);
        const local = boundary();
        if (local.status !== 'ready' && local.status !== 'missing') throw Error(local.reason);
        if (!tab.space.binding() && tab.localOrigin===id && local.status === 'ready') return local.rootPlacementKey;
        if (!ref.locationHint && !native.location(id) && local.status === 'ready')
          return local.rootPlacementKey;
        const scan = await discover();
        signal.throwIfAborted();
        const rows = scan.documents.filter((d: { resourceId: string }) => d.resourceId === id);
        if (
          !scan.complete ||
          rows.length > 1 ||
          rows.some((d: { state: string }) => d.state === 'ambiguous' || d.state === 'pending')
        )
          throw Error('Source identity could not be verified in this vault.');
        if (rows.length === 1) {
          const row = rows[0];
          const hash = row.byteHash ?? row.baseline?.nativeHash;
          if (!hash) throw Error('Source identity has no verified baseline.');
          if (local.status === 'ready') {
            const location = native.location(id);
            if (!location || vaultPath(location) !== vaultPath(row.location))
              throw Error(
                'Loaded source binding differs from the verified file. Reconcile its native file binding before opening this Space.',
              );
            await native.verifySelected(row.location, { resourceId: id, byteHash: hash }, signal);
          } else
            await native.openVerified(
              row.location,
              { resourceId: id, byteHash: hash },
              () => signal.throwIfAborted(),
              signal,
            );
        } else {
          const path = ref.locationHint;
          if (!path || !vaultContains(tab.root, path) || !scan.other?.includes(path))
            throw Error('Source Document unavailable. Restore the file or relink its verified identity.');
          await native.openCompatible(locationOf(path), tab.root, signal, id);
        }
        signal.throwIfAborted();
        const result = boundary();
        if (result.status !== 'ready') throw Error('Source Document unavailable.');
        return result.rootPlacementKey;
      }
      function Shell(props: { instance: Instance }) {
        const owner = useManagedWindowOwner();
        let shell!: HTMLElement;
        const chrome = createScrollChrome();
        const [failedTab, setFailedTab] = createSignal<Tab>();
        function toggleReading() {
          chrome.read(!chrome.reading());
          chrome.open('');
        }
        const [resolvedPlacement, showSource] = createSignal<string>(),
          [sourceError, sourceFailed] = createSignal(''),
          [retry, recheck] = createSignal(0);
        const [filename, name] = createSignal(''),
          [sourceBusy, setSourceBusy] = createSignal(false);
        const [placements, setPlacements] = createSignal(new Map<string,string|undefined>());
        const docId = createMemo(() => {
          const tab = active();
          return tab && sourceId(tab);
        });
        const placement = createMemo(() => {
          const tab=active();
          const p = editor.features.populatedSpaces && tab ? placements().get(activeOccurrence(tab)?.id ?? '') : resolvedPlacement();
          if (!p) return;
          const edge = editor.repository.state.placements[p];
          const block = edge && editor.repository.state.contents[edge.contentKey];
          const id =
            block &&
            ((block.payload.metadata as { documentId?: string } | undefined)?.documentId ?? block.payload.id);
          return block?.viewType === 'document-block' && id === docId() ? p : undefined;
        });
        const unavailable = () =>
          sourceError() || (editor.features.populatedSpaces && active() && placements().has(slot(active()!)??'') && !placement() ? 'Source unavailable' : '') ||
          (resolvedPlacement() && !placement() ? 'The canonical source is no longer available.' : '');
        const referencedDirty = (id:string) => native.isDirty(id) && !!untrack(()=>editor.repository.findDocumentResource(id));
        const [admittedRoots, setAdmittedRoot] = createStore<Record<string, string | undefined>>({});
        // Only definitions and verified source admissions affect the resource list.
        // Text edits observe the existing cheap per-Document dirty signal below.
        const placedDefinitions = createMemo(() => {
          const manifest = active()?.space.state();
          const result = new Map<string, { title: string; targetId: string }>();
          if (!manifest?.surfaces.some((s) => s.type === 'portal')) return result;
          const refs = new Map(manifest.resources.map((r) => [r.ref, r.resourceId]));
          const libraries = new Map<string, Map<string, PortalDefinition>>();
          for (const s of manifest.surfaces) {
            if (!s.portalId) continue;
            const ownerId = refs.get(s.ref)!;
            let library = libraries.get(ownerId);
            if (!library) {
              const pk = admittedRoots[ownerId],
                edge = pk && editor.repository.state.placements[pk];
              const meta = edge && editor.repository.state.contents[edge.contentKey]?.payload.metadata;
              const defs = documentPortalLibrary(meta);
              library = new Map(defs?.definitions.map((d) => [d.id, d]));
              libraries.set(ownerId, library);
            }
            const def = library.get(s.portalId);
            if (def) result.set(s.id, { title: def.title, targetId: def.target.documentId });
          }
          return result;
        });
        const selectedSource = () => {
          const tab = active(),
            occurrence = tab && activeOccurrence(tab);
          return occurrence?.type === 'portal' ? placedDefinitions().get(occurrence.id)?.targetId : docId();
        };
        const sourceDirty = () => !!selectedSource() && referencedDirty(selectedSource()!);
        const sourceRefs = createMemo(() => {
          const refs = active()?.space.state().resources ?? [];
          const byId = new Map(refs.map((r) => [r.resourceId, r]));
          for (const { targetId } of placedDefinitions().values()) {
            if (!byId.has(targetId))
              byId.set(targetId, { ref: targetId, kind: 'document', resourceId: targetId });
          }
          return [...byId.values()];
        });
        const sourceIndicators = mapArray(sourceRefs, ref => {
          return createMemo(() => referencedDirty(ref.resourceId) ? ref : undefined);
        });
        const dirtySources = createMemo(() => sourceIndicators().flatMap(indicator => indicator() ?? []));
        const saveStatus = () => {
          const tab = active();
          if (!tab) return '';
          if (sourceBusy() || tab.space.saving()) return 'Saving…';
          if (failedTab() === tab) return 'Save failed';
          if (dirtySources().length) return tab.space.dirty() ? 'Multiple unsaved changes' : 'Unsaved source changes';
          return tab.space.dirty() ? 'Unsaved arrangement' : 'Saved';
        };
        const sourceSaver = createDocumentSave(editor, {
          guard: () => life.signal.throwIfAborted(),
          vault: async () => ({ root: active()?.root ?? rootFor() }),
        });
        let queue:Promise<unknown> = Promise.resolve();
        let admissions = new Map<string,Promise<string | undefined>>();
        let discovery: Promise<VaultDiscovery> | undefined;
        let controller = new AbortController();
        function discover(tab:Tab, refresh=false) {
          if(refresh || !discovery)discovery=native.discoverVault(tab.root,controller.signal);
          return discovery;
        }
        function listResources(tab: Tab, refresh: boolean): Promise<VaultDiscovery> {
          if (!editor.features.vaultDiscoveryCache) return discover(tab, refresh);
          if (refresh) discovery = undefined;
          return native.browseVault(tab.root, refresh ? 'reconcile' : 'cached', controller.signal);
        }
        async function openSelection(tab: Tab, row: VaultDiscovery['documents'][number], asScroll: boolean) {
          const signal = controller.signal;
          const guard = () => {
            signal.throwIfAborted();
            if (active() !== tab) throw Error('Space selection changed.');
          };
          const hash = row.byteHash ?? row.baseline?.nativeHash;
          if (!hash || !vaultContains(tab.root, vaultPath(row.location)))
            throw Error('Document location or file evidence is unavailable. Refresh resources.');
          const expected = {resourceId:row.resourceId, byteHash:hash};
          // An explicit pick names a file. Cold Space references still resolve by
          // identity across the vault, including after a file moves.
          if (!asScroll) {
            await native.verifySelected(row.location, expected, signal);
            return;
          }
          const work = queue.then(async () => {
            guard();
            await native.openVerified(row.location, expected, guard, signal);
            guard();
            const boundary = editor.repository.readCanonicalResourceBoundary(row.resourceId);
            if (boundary.status !== 'ready') throw Error('The selected Document could not be opened.');
            setAdmittedRoot(row.resourceId, boundary.rootPlacementKey);
            admissions.set(row.resourceId, Promise.resolve(boundary.rootPlacementKey));
          });
          queue = work.catch(() => {});
          await work;
        }
        function admit(tab:Tab,ref:SpaceResource) {
          const pending=admissions, signal=controller.signal;
          let work=pending.get(ref.resourceId);
          const previous=untrack(()=>admittedRoots[ref.resourceId]);
          if(previous && !editor.repository.state.placements[previous])work=undefined;
          if(!work){
            work=queue.then(()=>{signal.throwIfAborted();return resolve(tab,signal,ref,()=>discover(tab));});
            pending.set(ref.resourceId,work);
            queue=work.then(pk=>{if(pk && !signal.aborted) setAdmittedRoot(ref.resourceId,pk);},()=>{pending.delete(ref.resourceId);});
          }
          return work;
        }
        createEffect(() => {
          const tab = active();
          retry();
          controller = new AbortController();
          const lifetime=controller;
          onCleanup(() => lifetime.abort());
          admissions=new Map();
          setAdmittedRoot(reconcile({}));
          discovery=undefined;
          setPlacements(new Map());
          untrack(() => {
            showSource(undefined);
            sourceFailed('');
            if (!tab) return;
            name(
              tab.space.binding()?.location.filename ??
                tab.space.state().title.replace(/[\\/:]/g, '-') + '.scroll',
            );
            if(editor.features.populatedSpaces)return;
            void resolve(tab, lifetime.signal).then(
              (p) => {
                if (!lifetime.signal.aborted) showSource(p);
              },
              (e) => {
                if (!lifetime.signal.aborted) sourceFailed(String(e));
              },
            );
          });
        });
        createEffect(() => {
          const request = transfer(),
            ready = placement(),
            tab = active();
          if (
            !request ||
            !ready ||
            !tab ||
            browsing() ||
            docId() !== request.id ||
            (owner && owner.manager.registry.activeWindowId !== owner.windowId)
          )
            return;
          let cancelled = false;
          onCleanup(() => {
            cancelled = true;
          });
          queueMicrotask(async () => {
            if (cancelled) return;
            const sessions = editor.documentSessions!;
            const destination = sessions
              .sessions()
              .find((s) => s.host.slotKey === slot(tab));
            const origin = sessions.sessions().find((s) => s.id === request.origin);
            const port = flint().find((p) => p.session() === origin);
            const current = () =>
              !cancelled &&
              transfer() === request &&
              !!destination?.current() &&
              destination.host.activity().active;
            if (
              !current() ||
              !origin ||
              !port ||
              !destination ||
              !sessions.transfers.atOrigin(origin)
            ) {
              if (transfer() === request) setTransfer(undefined);
              return;
            }
            try {
              const saved = request.bookmark,
                target = saved && destination.projection.nodeForPlacement(saved.placement);
              if (target) {
                if (!(await editor.focus.ensureRendered(target.key, current)) || !current()) return;
                editor.focus.request(target.key, {
                  reason: 'switch-to-scrollspace',
                  valid: current,
                });
                if (
                  saved.inline &&
                  editor.repository.state.contents[target.contentKey]?.revision === saved.version
                )
                  editor.mounts.get(target.key)?.restoreInlineSelection?.(saved.inline);
              }
              if (!current() || port.session() !== origin) return;
              sessions.presentations.checkInteraction(origin);
              port.closeTab?.(origin.host.slotKey, { preserveFocus: true });
            } catch (e) {
              notify(String(e));
            } finally {
              if (!cancelled && transfer() === request) setTransfer(undefined);
            }
          });
        });
        const saveSource = async (id?:string) => {
          if (!id) throw Error('Source Document unavailable.');
          if (sourceBusy()) throw Error('Source Save in progress.');
          setSourceBusy(true);
          try {
            if (!(await sourceSaver.save(id))) throw Error('Save cancelled.');
          } finally {
            setSourceBusy(false);
          }
        };
        const activePortalClusters = new Map<string, string>();
        function documentPortals(
          tab: Tab,
          id: string,
          place?: PortalHost['place'],
          surface?: SpatialPortal,
        ) {
          const source: PortalHost['source'] = (sourceId) => {
            const pk = admittedRoots[sourceId];
            if (!pk) return;
            const state = editor.repository.readState(),
              root = state.placements[pk];
            const doc = root && state.contents[root.contentKey];
            if (!doc || doc.viewType !== 'document-block') return;
            const metadata = doc.payload.metadata as { documentId?: string; title?: string } | undefined;
            if ((metadata?.documentId ?? doc.payload.id) !== sourceId) return;
            return {
              placement: pk,
              contentKey: doc.key,
              title: metadata?.title || native.location(sourceId)?.filename || sourceId,
            };
          };
          return (
            <FlintPortals
              surface={surface}
              host={{
                place,
                editor,
                ownerId: id,
                ownerKey: props.instance.nodeKey,
                activeClusters: activePortalClusters,
                windowId: () =>
                  props.instance.windowId ??
                  editor.windowManager?.ownerForNode(props.instance.nodeKey) ??
                  props.instance.nodeKey,
                source,
                location: (sourceId) => native.location(sourceId),
                documents: () =>
                  tab.space
                    .state()
                    .resources.map((r) => ({
                      id: r.resourceId,
                      title: source(r.resourceId)?.title || r.locationHint || r.resourceId,
                    })),
                readOnly: () => native.sourceReadOnly(id),
                editableSource: (sourceId) => !native.sourceReadOnly(sourceId),
                save: async (sourceId) => {
                  await saveSource(sourceId);
                  return true;
                },
                ensureSource: async (sourceId, signal, hint, refresh) => {
                  signal.throwIfAborted();
                  if (source(sourceId)) return;
                  const ref = tab.space.state().resources.find((r) => r.resourceId === sourceId) ?? {
                    ref: sourceId,
                    kind: 'document' as const,
                    resourceId: sourceId,
                    locationHint: hint && vaultPath(hint),
                  };
                  if (refresh) discovery = undefined;
                  const pk = await admit(tab, ref);
                  signal.throwIfAborted();
                  if (!pk) throw Error('Portal source unavailable.');
                },
                reveal: async (target) => {
                  const doc = source(target.documentId);
                  if (!doc) throw Error('Portal source unavailable.');
                  const rows = portalBlockChoices(editor.repository.readState(), doc.contentKey);
                  const pk = portalStart(editor, rows, target),
                    row = rows.find((r) => r.placement === pk);
                  if (!pk || !row) throw Error('Portal source block unavailable.');
                  const members = target.scope && boundedMembers(editor, rows, target, pk);
                  const range = members && boundedText(editor, members[0], target);
                  if (target.scope && !range) throw Error('Portal boundaries unavailable.');
                  await editor.commandRegistry.execute('flint.open', {
                    targetKey: desktop().state.rootKey,
                    args: { documentId: target.documentId },
                  });
                  await flintPort(target.documentId)?.application.revealPosition?.(
                    target.documentId,
                    row.id,
                    range?.start ?? 0,
                    range?.end ?? 0,
                  );
                },
              }}
            />
          );
        }
        const saveSpace = async (tab: Tab, requestedName: string) => {
          const target = tab.space.binding()?.location ?? {
            folder: tab.root,
            filename: vaultLeaf(requestedName),
          };
          if (!isSpaceFilename(target.filename)) throw Error('Choose a .scroll filename.');
          await tab.space.save(target, life.signal);
          const vault = flintPort(sourceId(tab))?.application.vault;
          if (vault?.state()?.root === tab.root)
            void vault.refresh().catch((e) => notify('Space saved. Library refresh failed. ' + String(e)));
        };
        const save = async (which: 'Space'|'Source'|'Sources'|'All') => {
          const tab=active(); if(!tab || sourceBusy())return;
          const requestedName=filename(), result:string[]=[];
          const ids=which==='Source' ? [selectedSource()] : which==='Space' ? [] :
            sourceRefs().map(r=>r.resourceId).filter(referencedDirty);
          for(const id of ids){
            const label=editor.features.populatedSpaces ? (id && native.location(id)?.filename) || id || 'Source' : 'Source';
            try{await saveSource(id);result.push(label+' saved');}catch(e){result.push(label+' Save failed. '+String(e));}
          }
          if(which==='Space' || which==='All' && tab.space.dirty()){
            try{await saveSpace(tab,requestedName);result.push('Space saved');}catch(e){result.push('Space Save failed. '+String(e));}
          }
          setFailedTab(result.some(r=>r.includes(' Save failed. ')) ? tab : undefined);
          if(active()===tab)notify(result.join(' · ')||'All changes saved');
        };
        function closeTab() {
          const tab = active();
          if (!tab || tab.space.saving() || sourceBusy()) return;
          checkInteraction();
          if (tab.space.dirty() && !confirm('Discard unsaved changes to this Space arrangement?')) return;
          const rest = tabs().filter((t) => t !== tab);
          ++openGeneration;
          setTabs(rest);
          selectTab(rest.at(-1));
          if (!rest.length) run(() => launch());
        }
        const openFlint = (switchContext = false) =>
          run(async () => {
            const id = docId(),
              tab = active();
            if (!id || !tab) return;
            const session = editor.documentSessions
              ?.sessions()
              .find((s) => s.host.slotKey === slot(tab));
            if (!session && editor.features.populatedSpaces) {
              const ref=sourceRef(tab);if(!ref || !await admit(tab,ref) || tab!==active() || sourceId(tab)!==id)return;
            }
            if(session)editor.documentSessions!.presentations.check(session);
            const focused = [editor.focus.state.focusedKey, editor.focus.state.lastFocusedKey].find(
              (k) => k && session?.projection.node(k),
            );
            const node = focused ? session?.projection.node(focused) : undefined;
            const selection = focused
              ? editor.mounts.get(focused)?.captureInlineSelection?.()
              : undefined;
            if (!flintPort(id))
              await editor.commandRegistry.execute('flint.open', {
                targetKey: desktop().state.rootKey,
                args: { documentId: id },
              });
            const port = flintPort(id),
              windowId = port?.windowId();
            if (!port || !windowId || active() !== tab) return;
            editor.windowManager?.lifecycle.reveal(windowId);
            const current = editor.windowManager?.lifecycle.readyTicket(windowId);
            if (
              typeof node?.payload.id === 'string' &&
              selection &&
              port.application.revealPosition
            )
              await port.application.revealPosition(
                id,
                node.payload.id,
                Math.min(selection.anchor, selection.head),
                Math.max(selection.anchor, selection.head),
              );
            else port.application.openDocument(id);
            // Keep even an unsaved arrangement in its existing tab with its local history.
            if (
              switchContext &&
              active() === tab &&
              current?.() &&
              port.application.activeDocumentId?.() === id &&
              port.session()?.host.activity().active
            ) {
              selectTab(undefined);
              browse(true);
              setLibraryRoot(tab.root);
              await refresh(tab.root);
            }
          });
        onMount(() => {
          function dismiss(event: PointerEvent) {
            if (chrome.menu() && !(event.target as Element)?.closest?.('.scroll-disclosure[data-expanded=true]')) chrome.open('');
          }
          document.addEventListener('pointerdown',dismiss,true);
          onCleanup(()=>document.removeEventListener('pointerdown',dismiss,true));
          const keydown = (event: KeyboardEvent) => {
            if (event.key==='Escape' && !event.isComposing && shell.contains(event.target as Node)) {
              if (chrome.menu()) {
                const trigger=shell.querySelector<HTMLButtonElement>('.scroll-disclosure[data-expanded=true] > button');
                chrome.open(''); trigger?.focus(); event.preventDefault(); event.stopImmediatePropagation(); return;
              }
              if (browsing() && active()) {browse(false); event.preventDefault(); return;}
            }
            if (
              event.defaultPrevented ||
              event.isComposing ||
              !(event.ctrlKey || event.metaKey) ||
              event.altKey ||
              !(event.target instanceof Element) ||
              !shell.contains(event.target)
            )
              return;
            if (research && event.target.closest('.research-panel')) {
              if (event.key.toLowerCase()==='s' && !event.shiftKey) {
                event.preventDefault();event.stopImmediatePropagation();
                const input=event.target;
                if(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) input.dispatchEvent(new Event('change',{bubbles:true}));
                const l=research.library(),id=input.closest('[data-save-waypoint]')?l.selected():l.active();
                if(id)research.run(()=>l.save(id));
              }
              return;
            }
            if (event.target.closest('.flint-portals,.space-portal-body .portal-body')) {
              if (event.key.toLowerCase()==='s' && !event.shiftKey) {
                event.preventDefault();event.stopImmediatePropagation();
                const source=editor.documentSessions?.forElement(event.target)?.sourceDocumentId ?? event.target.closest<HTMLElement>('[data-portal-source]')?.dataset.portalSource ?? selectedSource();
                run(()=>saveSource(source));
              }
              return;
            }
            if (editorInputBoundary(event)) {
              dispatchEditorSave(event, editor.bindings, () => void save('Source'));
              return;
            }
            const k = event.key.toLowerCase(),
              text =
                !!event.target.closest('.space-local,.scrollspace-paper,.document-style-bar') &&
                !event.target.closest('.space-move');
            if (k === 's' && !event.shiftKey) {
              event.preventDefault();
              event.stopImmediatePropagation();
              void save(text ? 'Source' : 'Space');
              return;
            }
            if (text || event.target.closest('input,textarea,select,[contenteditable=true]')) return;
            if (k === 'z' || k === 'y') {
              event.preventDefault();
              event.stopImmediatePropagation();
              const s = active()?.space;
              if (k === 'y' || event.shiftKey) s?.redo();
              else s?.undo();
            }
          };
          window.addEventListener('keydown', keydown, true);
          onCleanup(() => window.removeEventListener('keydown', keydown, true));
          if (owner)
            onCleanup(
              owner.manager.lifecycle.guard(
                owner.windowId,
                () => !sourceBusy() && !tabs().some((t) => t.space.saving()),
              ),
            );
        });
        return (
          <section ref={shell} class="persistent-space" aria-label="Scroll application" data-reading={chrome.reading()} data-research-open={research?.opened()}>
            <header class="space-header">
              <strong class="scroll-brand"><img src={scrollIcon} alt=""/>Scroll</strong>
              <Disclosure chrome={chrome} label="Space menu" text={active() ? filename() || active()!.space.state().title : 'Spaces'} icon={<IconChevronDown/>} class="scroll-space-choice">
              <select
                aria-label="Open Space tabs"
                value={active()?.space.state().spaceId ?? ''}
                onChange={(e) =>
                  run(() => { const id=e.currentTarget.value; chrome.open(''); selectTab(tabs().find(t=>t.space.state().spaceId===id)); })
                }
              >
                <option value="" disabled>
                  Open Spaces
                </option>
                <For each={tabs()}>
                  {(tab) => (
                    <option value={tab.space.state().spaceId}>
                      {tab.space.binding()?.location.filename ?? tab.space.state().title}
                      {tab.space.dirty() ? ' •' : ''}
                    </option>
                  )}
                </For>
              </select>
                <Show when={active()}>{tab=><>
                  <label>Space filename<input aria-label="Space filename" value={filename()} disabled={!!tab().space.binding()} onInput={e=>name(e.currentTarget.value)}/></label>
                  <button onClick={()=>run(closeTab)}>Close Space</button>
                </>}</Show>
              </Disclosure>
              <Action label="Library" text="Library" icon={<IconBook/>} expanded={browsing()} run={() =>
                  run(async () => {
                    checkInteraction();
                    browse(!browsing());
                    choose(undefined);
                    if (browsing()) {
                      const root = active()?.root ?? libraryRoot();
                      setLibraryRoot(root);
                      await refresh(root);
                    }
                  })
                }
/>
              {research && <Action label="Research trails" text="Trails" tip={research.library().trail()?.title || 'Research trails'} class={research.library().trail() ? 'scroll-active-trail' : ''} icon={<IconRoute/>} expanded={research.opened()} run={()=>research.run(()=>research.opened()?research.show(false):research.openPanel())}/>}
              <div class="scroll-header-space"/>
              <Show when={active()}>{tab=><>
                <div class="scroll-history">
                  <Action label={'Undo '+(tab().space.undoLabel()??'arrangement')} icon={<IconArrowBackUp/>} disabled={!tab().space.undoLabel()} run={tab().space.undo}/>
                  <Action label={'Redo '+(tab().space.redoLabel()??'arrangement')} icon={<IconArrowForwardUp/>} disabled={!tab().space.redoLabel()} run={tab().space.redo}/>
                </div>
                <div class="scroll-save">
                  <Action label="Save All" text="Save" icon={<IconDeviceFloppy/>} disabled={sourceBusy()||tab().space.saving()} run={()=>void save('All')}/>
                  <Disclosure chrome={chrome} label="Save options" icon={<IconChevronDown/>}>
                    <button disabled={tab().space.saving()} onClick={()=>void save('Space')}>Save Space</button>
                    <button disabled={!(placement() || selectedSource() && admittedRoots[selectedSource()!])||sourceBusy()} onClick={()=>void save('Source')}>Save Source Document</button>
                    <Show when={editor.features.populatedSpaces}><button disabled={sourceBusy()} onClick={()=>void save('Sources')}>Save All Sources</button></Show>
                    <button disabled={sourceBusy()||tab().space.saving()} onClick={()=>void save('All')}>Save All</button>
                  </Disclosure>
                </div>
                <span class="scroll-save-status" role="status" data-space-dirty={tab().space.dirty()} data-source-dirty={sourceDirty()}
                  title={[saveStatus(),...dirtySources().map(r=>r.locationHint??r.resourceId), unavailable()].filter(Boolean).join(' · ')}>{saveStatus()}</span>
                <Show when={editor.features.populatedSpaces}><Action label="Inspector" icon={<IconLayoutSidebarRight/>} pressed={chrome.layout.inspector && !chrome.reading()}
                  run={()=>{if(chrome.reading()) chrome.inspect(chrome.layout.panel); else chrome.prefer({inspector:!chrome.layout.inspector});}}/></Show>
              </>}</Show>
              <Disclosure chrome={chrome} label="Workspace menu" icon={<IconDots/>} class="scroll-workspace-menu">
                <button onClick={toggleReading}>{chrome.reading()?'Exit reading mode':'Reading mode'}</button>
                <Show when={editor.features.populatedSpaces}><button onClick={()=>chrome.prefer({palette:!chrome.layout.palette})}>{chrome.layout.palette?'Hide tool palette':'Show tool palette'}</button>
                  <button onClick={()=>chrome.inspect('Resources')}>Browse resources</button></Show>
                <Show when={active()}>{tab=><div class="scroll-menu-history">
                  <button disabled={!tab().space.undoLabel()} onClick={tab().space.undo}>Undo arrangement</button>
                  <button disabled={!tab().space.redoLabel()} onClick={tab().space.redo}>Redo arrangement</button>
                </div>}</Show>
              </Disclosure>
            </header>
            <Show when={browsing()}>
              <div class="space-library">
                <h3>{choice() ? 'Choose an associated Space' : 'Space library'}</h3>
                <Show when={editor.features.populatedSpaces && !choice()}><button onClick={()=>add({space:spaceSession(newSpace('Untitled Space')),root:libraryRoot()})}>New Space</button></Show>
                <For each={listing().filter((r) => !choice() || r.sourceId === choice())}>
                  {(row) => (
                    <button
                      disabled={!!row.error}
                      title={row.error ?? vaultPath(row.location)}
                      onClick={() => run(() => launch({ location: row.location, vaultRoot: libraryRoot() }))}
                    >
                      {row.title ?? row.location.filename} · {vaultPath(row.location)}
                    </button>
                  )}
                </For>
                <For
                  each={tabs().filter((t) => !t.space.binding() && (!choice() || sourceId(t) === choice()))}
                >
                  {(t) => (
                    <button onClick={() => run(() => selectTab(t))}>{t.space.state().title} · Unsaved</button>
                  )}
                </For>
                <Show when={choice() ?? docId()}>
                  {(id) => (
                    <button onClick={() => run(() => create(id(), rootFor(id())))}>
                      New Space for this Document
                    </button>
                  )}
                </Show>
                <Show when={editor.features.populatedSpaces && !choice()}>
                  <button onClick={() => run(() => {
                    if (!active()) add({space:spaceSession(newSpace('Untitled Space')),root:libraryRoot()});
                    browse(false);
                    chrome.inspect('Resources');
                  })}>Add Document from Vault</button>
                </Show>
                <Show when={!editor.features.populatedSpaces && !choice() && !docId()}>
                  <button onClick={() => run(async () => {
                    const version=listingGeneration, generation=openGeneration, root=libraryRoot();
                    const result:VaultDiscovery=await native.discoverVault(root,life.signal);
                    if (version!==listingGeneration || generation!==openGeneration || !browsing()) return;
                    if (!result.complete) throw Error('Document listing is incomplete.');
                    setSources(result.documents);
                    if (!result.documents.length) notify('No native Documents found in this vault.');
                  })}>Choose Source Document</button>
                  <For each={sources()}>{source=>
                    <button disabled={source.state==='ambiguous' || source.state==='pending'}
                      onClick={()=>run(()=>create(source.resourceId,libraryRoot(),undefined,source))}>
                      New Space for {source.title || source.location.filename} · {vaultPath(source.location)}
                    </button>
                  }</For>
                  <For each={sources() ? [] : flintPort()?.application.documents()}>
                    {(doc) => (
                      <button onClick={() => run(() => create(doc.id))}>New Space for {doc.title}</button>
                    )}
                  </For>
                </Show>
                <Show when={!listing().length && !choice() && !flintPort()?.application.documents().length}>
                  <p>No saved Spaces in this vault.</p>
                </Show>
              </div>
            </Show>
            <Show when={active()} keyed>
              {(tab) => (
                <>
                  <main class="space-stage flint-application">
                    <Show when={editor.features.populatedSpaces} fallback={
                    <Show
                      when={placement()}
                      keyed
                      fallback={
                        <div class="space-placeholder">
                          <strong>
                            {tab.space.state().resources[0]?.locationHint ?? docId() ?? 'Empty Space'}
                          </strong>
                          <p>{unavailable() || (docId() ? 'Resolving source…' : 'No principal scroll')}</p>
                          <Show when={unavailable()}>
                            <button onClick={() => recheck((n) => n + 1)}>Retry source resolution</button>
                          </Show>
                        </div>
                      }
                    >
                      {(p) => (
                        <RetainedDocumentHost
                          ownerKey={props.instance.nodeKey}
                          slotKey={tab.space.state().spaceId}
                          placement={p}
                          selected={true}
                          kind="scrollspace"
                          sourceDocumentId={sourceId(tab)}
                          render={() => (
                            <TransientDocumentView
                              editor={editor}
                              placement={p}
                              space={tab.space}
                              selected={true}
                              bookmark={() => tab.bookmark}
                              remember={(v) => (tab.bookmark = v)}
                              openFlint={openFlint}
                            />
                          )}
                        />
                      )}
                    </Show>
                    }><PopulatedSpace libraryOpen={browsing()} chrome={chrome} research={research} view={tab.view??(tab.view=spaceViewState())} editor={editor} owner={props.instance.nodeKey} space={tab.space} active={()=>activeOccurrence(tab)?.id}
                      select={id=>{if(tab.selectedId!==id){tab.selectedId=id;selectionChanged(n=>n+1);}}}
                      portalTitle={id=>placedDefinitions().get(id)?.title}
                      portals={editor.features.scrollPortals && editor.features.flintPortals ? (id,place,surface)=>documentPortals(tab,id,place,surface) : undefined}
                      openSelection={(row,asScroll)=>openSelection(tab,row,asScroll)}
                      discover={refresh=>listResources(tab,refresh)} resolve={ref=>admit(tab,ref)} dirty={referencedDirty} readOnly={id=>native.sourceReadOnly(id)}
                      ready={(id,pk)=>setPlacements(old=>{if(old.has(id)&&old.get(id)===pk)return old;return new Map(old).set(id,pk);})}
                      initialBookmark={tab.bookmark} openFlint={openFlint} notify={notify}/></Show>
                  </main>
                  <Show when={!editor.features.populatedSpaces}><footer class="scroll-statusbar">
                    <output aria-label="Scroll position">{activeOccurrence(tab)?.x??0}, {activeOccurrence(tab)?.y??0}</output>
                    <Disclosure chrome={chrome} label="Grid settings" icon={<IconLayoutGrid/>}><GridSettings space={tab.space}/></Disclosure>
                  </footer></Show>
                </>
              )}
            </Show>
            <Show when={message()}>
              <div class="space-status" role="status">
                {message()} <button type="button" title="Dismiss message" aria-label="Dismiss message" onClick={()=>notify('')}>×</button>
              </div>
            </Show>
            {research && <Show when={research.opened()}><TrailPanel desk={research}/></Show>}
            <sourceSaver.Dialogs />
          </section>
        );
      }
      const App = (props: { nodeKey: string }) => {
        const owner = useManagedWindowOwner(),
          instance = { nodeKey: props.nodeKey, windowId: owner?.windowId };
        onMount(() => {
          mounted([...instances(), instance]);
          onCleanup(() => mounted(instances().filter((i) => i !== instance)));
        });
        return editor.features.applicationPresentations ? (
          <RegisteredApplicationView
            editor={editor}
            application={key}
            workspace="desktop"
            instance={instance}
            host={originPresentationHost}
          />
        ) : (
          <Shell instance={instance} />
        );
      };
      scope.own(
        editor.registry.register(
          { type: 'scrollspace-application-block', capabilities: ['container'], view: App },
          scope.owner,
        ),
      );
    },
  };
}
