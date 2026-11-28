import {CavernRetrieval} from './retrieval-host.js';
import {createApplicationServiceHost} from './application-services/host.js';
import {imageReferenceRouter} from './image-reference.js';
/** One application-level folder context; existing stores remain confined to it. */
import { Router, type RequestHandler } from 'express';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import multer from 'multer';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { PhextVFS } from '../src/phext/vfs.js';
import { SqliteKnowledgeHost } from './sqlite-knowledge-host.js';
import { createHistoryService } from './history-router.js';
import { createNativeDocumentStoreRouter } from './native-document-store.mjs';
import { createDocumentStoreRouter } from './document-store.js';
import { createWorkspaceStoreRouter } from './workspace-store.js';
import { featureFlags } from '../src/configuration.js';
import { createManagedAssetService } from './managed-assets-router.mjs';
// (server/phext-settings.mjs is loaded by URL below, like the
// other phext modules — a static import would not resolve from
// the tsc-emitted dist tree.)
import { normalizePolicy } from '../src/knowledge/policy.js';
import { dataRoot } from './data-root.js';

type CavernMode = 'phext' | 'native';
type Cavern = { path: string; name: string; cavernGuid: string; session: string; mode: CavernMode };
type ModeResolution = { mode: CavernMode | 'ambiguous' | 'none'; source: 'marker' | 'derived' | 'none' };
type Preferences = { lastCavernPath?: string; recentCaverns: Array<Omit<Cavern, 'session'>> };
const run = promisify(execFile);
const fail = (message: string, status = 409): never => { throw Object.assign(new Error(message), { status }); };
const appHome = () => process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Mutable')
  : process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Mutable')
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'mutable');

/**
 * H1 (bug hunt, 2026-11-05): the bound on lifecycle waits that have
 * no rejection path of their own. A Cavern switch waits for the
 * in-flight API requests to drain; one request that never finishes
 * (a dead client, a half-open socket — no finish, no close) must
 * not wedge the server permanently. After this long the switch
 * proceeds anyway and logs it; the session fence then rejects the
 * stragglers. close() bounds its wait on the serial queue the
 * same way.
 */
const DRAIN_TIMEOUT_MS = 15_000;

export function createCavernLifecycle(options: { stateFile?: string; drainTimeoutMs?: number } = {}) {
  const stateFile = options.stateFile || path.join(appHome(), 'caverns.json');
  const drainTimeoutMs = options.drainTimeoutMs ?? DRAIN_TIMEOUT_MS;
  const router = Router();
  let preferences: Preferences = { recentCaverns: [] }, loaded = false, recovery: { path: string; error: string } | undefined;
  let current: Cavern | undefined, runtime: ReturnType<typeof stores> | undefined, switching = false;
  let requests = 0, drain: (() => void) | undefined, tail = Promise.resolve();
  const serial = <T>(action: () => Promise<T>): Promise<T> => {
    const work = tail.then(action); tail = work.then(() => {}, () => {}); return work;
  };
  // The drain wait behind a Cavern switch, bounded by H1's timeout:
  // resolves when the middleware's request counter reaches zero
  // (the middleware invokes `drain`), or when the timeout fires —
  // whichever comes first. `drain` is cleared on timeout so a late
  // finish cannot resolve a later switch's wait early by mistake.
  const waitForDrain = () => new Promise<void>(resolve => {
    const timer = setTimeout(() => {
      drain = undefined;
      console.warn(`Cavern switch: ${requests} API request(s) still in flight after ${drainTimeoutMs} ms; proceeding without them.`);
      resolve();
    }, drainTimeoutMs);
    drain = () => { clearTimeout(timer); resolve(); };
  });
  const load = async () => {
    if (loaded) return;
    try {
      const value = JSON.parse(await fs.readFile(stateFile, 'utf8'));
      if (!Array.isArray(value.recentCaverns) || (value.lastCavernPath !== undefined && typeof value.lastCavernPath !== 'string')) fail('Cavern preferences are invalid.');
      preferences = value;
    } catch (error) { if ((error as any).code !== 'ENOENT') throw error; }
    loaded = true;
  };
  const persist = async (value: Preferences) => {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    const temporary = `${stateFile}.${randomUUID()}.tmp`;
    try { await fs.writeFile(temporary, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' }); await fs.rename(temporary, stateFile); }
    finally { await fs.unlink(temporary).catch(() => {}); }
    preferences = value;
  };
  const resolve = (input: unknown) => {
    if (typeof input !== 'string' || !input.trim() || input.includes('\0')) return fail('Choose a Cavern folder.', 400);
    // Relative paths are explicitly supplied paths, resolved under
    // the server's data root (Will, 2026-11-28: runtime data operates
    // out of /var/lib/mutable) — never relative to the project, so a
    // Cavern named with a relative path can no longer land inside
    // the checkout. Absolute and ~/ paths are the user's explicit
    // choice and resolve as given.
    const expanded = input === '~' ? os.homedir() : input.startsWith('~/') ? path.join(os.homedir(), input.slice(2)) : input;
    return path.resolve(dataRoot(), expanded);
  };
  // ---- Mode resolution (mode selection design §2). The mode is a
  // per-Cavern property recorded in the Cavern's own state record:
  // `mode` in the L7 `/.control/cavern-state.json` inside
  // cavern.phext, or in `.mutable/cavern-state.json` on the native
  // side. caverns.json is never the source of truth (it may cache
  // the mode for recents badging only). This resolver is the only
  // code that interprets the records and the layout.
  const hasFile = async (candidate: string) => {
    try { return (await fs.lstat(candidate)).isFile(); } catch { return false; }
  };
  const readNativeMarker = async (root: string): Promise<boolean> => {
    try {
      const state = JSON.parse(await fs.readFile(path.join(root, '.mutable', 'cavern-state.json'), 'utf8'));
      return state?.mode === 'native';
    } catch { return false; }
  };
  const readPhextMarker = (root: string): boolean => {
    // A brief read-only VFS open for the L7 record; only used when
    // the folder's contents make the answer matter (a phext is
    // present). Multiple VFS instances over one file are coherent
    // by the flush-generation discipline.
    try {
      const vfs = PhextVFS.open(path.join(root, 'cavern.phext'));
      try {
        const state = JSON.parse(vfs.readTextFile('/.control/cavern-state.json'));
        return state?.mode === 'phext';
      } finally { vfs.close(); }
    } catch { return false; }
  };
  const resolveMode = async (root: string): Promise<ModeResolution> => {
    const phextPresent = await hasFile(path.join(root, 'cavern.phext'));
    const dbPresent = await hasFile(path.join(root, '.mutable', 'mutable.db'));
    if (phextPresent && dbPresent) {
      // Marker present → marker decides (an upgraded Cavern's
      // normal state). The phext record is checked first: the one
      // supported flow that leaves BOTH records behind is the
      // upgrade, whose commit point is the phext-side record —
      // the native record beside it is the frozen era's marker.
      // No marker on either side → genuinely ambiguous: refuse
      // and ask; never guess.
      if (readPhextMarker(root)) return { mode: 'phext', source: 'marker' };
      if (await readNativeMarker(root)) return { mode: 'native', source: 'marker' };
      return { mode: 'ambiguous', source: 'none' };
    }
    if (phextPresent) return readPhextMarker(root) ? { mode: 'phext', source: 'marker' } : { mode: 'phext', source: 'derived' };
    if (dbPresent) return (await readNativeMarker(root)) ? { mode: 'native', source: 'marker' } : { mode: 'native', source: 'derived' };
    return { mode: 'none', source: 'none' };
  };
  const inspect = async (input: unknown) => {
    let target = resolve(input);
    try {
      if (!(await fs.stat(target)).isDirectory()) fail('This location is not a folder.');
      target = await fs.realpath(target);
      await fs.access(target, constants.R_OK | constants.W_OK | constants.X_OK);
      let established = false;
      try { if (!(await fs.lstat(path.join(target, '.mutable'))).isDirectory()) fail('The .mutable location is not a directory.'); established = true; }
      catch (error) { if ((error as any).code !== 'ENOENT') throw error; }
      // A phext-only Cavern whose knowledge has been unraveled may
      // have no .mutable at all; the Cavern phext itself is the
      // established marker then.
      if (!established) {
        try { if ((await fs.lstat(path.join(target, 'cavern.phext'))).isFile()) established = true; }
        catch (error) { if ((error as any).code !== 'ENOENT') throw error; }
      }
      if (!established) return { path: target, name: path.basename(target), state: 'folder' as const };
      // The client never interprets files itself: inspect reports
      // the resolved mode (and whether it came from the Cavern's
      // record or from layout derivation) alongside the state.
      const resolution = await resolveMode(target);
      return { path: target, name: path.basename(target), state: 'cavern' as const, mode: resolution.mode, modeSource: resolution.source };
    } catch (error) {
      if ((error as any).code === 'ENOENT') return { path: target, name: path.basename(target), state: 'missing' as const };
      throw error;
    }
  };
  function stores(root: string, mode: CavernMode) {
    const sql = new SqliteKnowledgeHost({ root, entitiesEnabled: featureFlags.sqliteEntities, semanticServicesEnabled: featureFlags.sqliteSemanticServices, thesisEnabled: featureFlags.thesis, cardexEnabled: featureFlags.cardex, verifyCardexImage:async ref=>{if(!assets)throw Error("Managed assets unavailable");const {manifest}=await assets.store.get(ref.assetId,ref.cavernId);if(!["image/png","image/jpeg"].includes(manifest.mediaType))throw Error("Canonical image must be PNG or JPEG");} });
    const history = createHistoryService({ root });
    // Mode wiring (design §3): the mode reaches every subsystem
    // through REGISTRATION, and registration happens only here.
    //
    // Phext mode: every store lives in <root>/cavern.phext. The
    // gates consumers (history, jobs, publications, managed assets)
    // go through the stage-C gates phext backend; the native
    // document stores through phext-fs (server/phext-fs.mjs) —
    // documents, pair journals, relocation records, the legacy
    // stores and uploads; the knowledge layer through the phext
    // registry, its canonical records in L3 (SQLite survives only
    // as an ephemeral replica in temp). Registration must complete
    // before any consumer pins a directory, so establish() awaits
    // `phextReady` before the stores are used.
    //
    // Native mode: no PhextVFS is opened and nothing is registered
    // anywhere; `phextReady` stays undefined (every existing
    // `await next.phextReady` tolerates that). Each subsystem then
    // takes its disk branch by the absence of registration — gates
    // to the disk backend + worker, document stores through
    // phext-fs to real fs, knowledge to the disk foundation.
    let phextVfs: PhextVFS | undefined;
    let phextReady: Promise<void> | undefined;
    if (mode === 'phext') {
      phextVfs = PhextVFS.openOrCreate(path.join(root, 'cavern.phext'));
      const vfs = phextVfs;
      phextReady = (async () => {
      const gates = await import(pathToFileURL(path.resolve('scripts/stage-c-gates/filesystem.mjs')).href);
      gates.registerPhextBackend({ root, vfs });
      const phextFs = await import(pathToFileURL(path.resolve('server/phext-fs.mjs')).href);
      phextFs.registerPhextFs({ root, vfs });
      const knowledge = await import(pathToFileURL(path.resolve('src/knowledge-sqlite/phext-registry.mjs')).href);
      knowledge.registerPhextKnowledge({ root, phextPath: path.join(root, 'cavern.phext'), vfs });
      // A migrated Cavern's strata record carries its
      // remaining-on-disk list; preserve it across opens instead of
      // overwriting it with an empty list.
      let preservedOnDisk: unknown[] = [];
      try {
        const previous = JSON.parse(vfs.readTextFile('/.control/phext-strata.json'));
        if (Array.isArray(previous?.onDisk)) preservedOnDisk = previous.onDisk;
      } catch { /* a phext-born Cavern has no prior record */ }
      vfs.writeFile('/.control/phext-strata.json', JSON.stringify({
        v: 1,
        phextBacked: { documents: 1, pairJournals: 2, knowledge: 3, history: 4, services: 5, assets: 6, control: 7, legacyDocumentStores: 1, documentSavesJournal: 3, uploads: 1 },
        onDisk: preservedOnDisk,
      }));
      vfs.flush();
      })();
    }
    const coordinate = <T>(action: () => Promise<T>) => sql.foreground(action);
    const api = Router();
    let retrieval:CavernRetrieval|undefined;
    api.use('/retrieval',(req,res,next)=>retrieval?retrieval.router()(req,res,next):res.status(409).json({Success:false,Error:'Semantic retrieval unavailable'}));
    // Applications share the root Cavern; they may still browse its subfolders.
    api.use((req, res, next) => {
      if (req.body?.vault !== undefined && req.body.vault !== '.') { res.status(409).json({ Success: false, Error: 'Use the current Cavern. Open another Cavern from the Mutable system control.' }); return; }
      next();
    });
    api.use('/sqlite/knowledge', sql.router());
    api.use('/history', history.router);
    if(featureFlags.dialecticLargeImageConsent)api.use('/image-reference',imageReferenceRouter());
    if (featureFlags.nativeDocumentPersistence) api.use('/native', createNativeDocumentStoreRouter({ root, coordinate, defaultVault: '.', establishVault: vault => sql.establish(vault) }));
    api.use(createDocumentStoreRouter({ root, coordinate, history }));
    // Workspace files are ordinary files within this same Cavern.
    api.use(createWorkspaceStoreRouter({ documentRoot: root, workspaceRoot: root, coordinate }));
    let assets: ReturnType<typeof createManagedAssetService> | undefined;
    let services: ReturnType<typeof createApplicationServiceHost> | undefined;
    api.use('/services', (req,res,next)=>services ? services.router(req,res,next) : res.status(404).json({Success:false,Error:'Application services unavailable'}));
    api.use('/assets', (req, res, next) => assets ? assets.router(req, res, next) : res.status(409).json({ Success: false, Error: 'Managed assets are unavailable.' }));
    let indexLease: string | undefined;
    let indexPolicy: ReturnType<typeof normalizePolicy> | undefined;
    let indexWork: ReturnType<typeof sql.status> | undefined;
    const indexStatus = () => {
      if (indexWork) return indexWork;
      // Browser polling stops while closed/asleep. The host deliberately expires
      // idle leases; retain the policy and reacquire instead of blocking startup.
      const read = async () => {
        if (indexLease) {
          try { return await sql.status(indexLease); }
          catch (error) {
            if (!(error instanceof Error) || error.message !== 'SQLite lease expired') throw error;
            indexLease = undefined;
          }
        }
        indexLease = (await sql.acquire('.', indexPolicy!)).lease;
        return sql.status(indexLease);
      };
      // Startup and status requests can overlap; only one replacement lease is needed.
      indexWork = read().finally(() => { indexWork = undefined; });
      return indexWork;
    };
    return { api, sql, attachmentServices:()=>assets&&services?{store:assets.store,executor:services.executor}:undefined, mode, phextReady, phextVfs,
      async activateAssets(cavern: Cavern) {
        if(featureFlags.folioSemanticReading){
          let folio: Promise<ReturnType<typeof Router>> | undefined;
          api.use('/folio',(req,res,next)=>{
            folio ??= import('./folio-router.mjs').then(({folioRouter})=>folioRouter({cavernId:cavern.cavernGuid,store:()=>assets?.store,knowledge:sql,scope:'.'}));
            void folio.then(router=>router(req,res,next)).catch(next);
          });
        }
        if(featureFlags.semanticRetrieval&&featureFlags.derivedRetrieval){retrieval=new CavernRetrieval(sql,root,cavern.cavernGuid,{deferStartup:true});await retrieval.start();}
        if(featureFlags.applicationServices)services=createApplicationServiceHost({root,cavernId:cavern.cavernGuid,nativeEnabled:featureFlags.nativeDocumentPersistence,publicationEnabled:featureFlags.webPublishing,academicEnabled:featureFlags.academicResourceLoaders,iiifEnabled:featureFlags.iiifResourceLoaders,crossResourceEnabled:featureFlags.crossResourceLoaders,structuredEnabled:featureFlags.structuredResources,deterministicEnabled:featureFlags.deterministicAcademicResources,webEnabled:featureFlags.webResourceViewers,everydayEnabled:featureFlags.everydayWebResources,academic:(request,signal)=>sql.academic(request,signal),assets:()=>assets?.store,knowledge:(request,signal)=>sql.entityLookup({vault:'.',request},signal,true)});
        if (featureFlags.managedAssetClipboard) { assets = createManagedAssetService({ root, quillEnabled:featureFlags.quill, cavernId: cavern.cavernGuid, session: cavern.session,crossResourceEnabled:featureFlags.crossResourceLoaders,structuredEnabled:featureFlags.structuredResources,deterministicEnabled:featureFlags.deterministicAcademicResources,webEnabled:featureFlags.webResourceViewers,inspectOriginal:(bytes,mediaType,signal)=>{if(!services)throw Error('Application services unavailable');return services.executor.run(['application/xml','application/epub+zip','application/x-bibtex','application/x-research-info-systems'].includes(mediaType)?{kind:'academic-original-inspect',bytes,mediaType}:mediaType==='application/pdf'?{kind:'pdf-inspect',bytes}:{kind:'json-inspect',bytes},signal);} }); return assets.recover(); } },
      async index(policy: any) { indexPolicy ??= normalizePolicy(policy); const result=await indexStatus();retrieval?.resume();return result; },
      async status() { return indexPolicy ? indexStatus() : undefined; },
      async close() { await retrieval?.close(); await services?.close(); await assets?.close(); await indexWork?.catch(() => {}); await sql.close(); await history.dispose(); if (mode === 'phext') { await phextReady?.catch(() => {}); const phextFs = await import(pathToFileURL(path.resolve('server/phext-fs.mjs')).href); phextFs.unregisterPhextFs(root); const knowledge = await import(pathToFileURL(path.resolve('src/knowledge-sqlite/phext-registry.mjs')).href); knowledge.unregisterPhextKnowledge(root); const gates = await import(pathToFileURL(path.resolve('scripts/stage-c-gates/filesystem.mjs')).href); await gates.unregisterPhextBackend(root); phextVfs?.close(); } },
    };
  }
  // Mode selection replaces the cutover's convert-on-encounter:
  // opening a Cavern NEVER converts it. The mode is resolved from
  // the Cavern's own record (resolveMode above) before any store
  // opens; a derived mode is written into the record once the open
  // succeeds, so derivation happens at most once and a failed open
  // leaves the folder byte-identical. Generation happens only when
  // phext is the resolved/chosen mode for a folder that has disk
  // content but no phext yet — a folder being set up as a phext
  // Cavern, or a legacy `.mutable` home with no database — and it is
  // the non-destructive generation: originals stay in place.
  const generateIfChosenPhext = async (root: string) => {
    if (await hasFile(path.join(root, 'cavern.phext'))) return;
    const entries = await fs.readdir(root).catch(() => [] as string[]);
    if (!entries.length) return; // brand-new empty folder: stores() creates the phext at open
    const transfer = await transferModule();
    const hasKnowledge = await hasFile(path.join(root, '.mutable', 'mutable.db'));
    await transfer.migrateCavernToPhext({
      root, openVfs: PhextVFS, ...(hasKnowledge ? {} : { allowNoKnowledge: true }),
    });
  };
  // Write/refresh the Cavern's own state record on the side its
  // mode names. Spread-preserving: fields a flow does not own (a
  // migration's migratedUtc) survive every refresh.
  const writeStateRecord = async (root: string, mode: CavernMode, fields: Record<string, unknown>, openVfs?: PhextVFS) => {
    if (mode === 'phext') {
      const vfs = openVfs ?? PhextVFS.open(path.join(root, 'cavern.phext'));
      try {
        let state: Record<string, unknown> = { v: 1 };
        try { state = { ...JSON.parse(vfs.readTextFile('/.control/cavern-state.json')) }; } catch { /* first write */ }
        vfs.writeFile('/.control/cavern-state.json', JSON.stringify({ ...state, v: 1, mode: 'phext', ...fields }));
        vfs.flush();
      } finally { if (!openVfs) vfs.close(); }
      return;
    }
    const statePath = path.join(root, '.mutable', 'cavern-state.json');
    let state: Record<string, unknown> = { v: 1 };
    try { state = { ...JSON.parse(await fs.readFile(statePath, 'utf8')) }; } catch { /* first write */ }
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    const temporary = `${statePath}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify({ ...state, v: 1, mode: 'native', ...fields }), { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, statePath);
    } finally { await fs.unlink(temporary).catch(() => {}); }
  };
  const establish = async (input: unknown, intent: unknown, confirmed = false, requestedMode?: unknown) => {
    await load();
    let target = await inspect(input);
    if (target.state === 'missing') {
      if (intent !== 'create') fail('The Cavern folder could not be found.');
      // Only create the named child of an existing, explicitly selected parent.
      await fs.access(path.dirname(target.path), constants.W_OK | constants.X_OK);
      let created = false;
      try { await fs.mkdir(target.path); created = true; } catch (error) { if ((error as any).code !== 'EEXIST') throw error; }
      target = await inspect(target.path);
      // A competing creator requires the same ordinary-folder confirmation.
      if (target.state === 'missing') fail('The Cavern folder could not be created.');
      if (!created && target.state === 'folder' && !confirmed) return { confirmation: true, target };
    } else if (target.state === 'folder' && !confirmed) return { confirmation: true, target };
    if (current?.path === target.path) return { current };
    // Resolve the mode (design §2.4/§4.2). A recorded or derivable
    // mode governs — a requested mode is honored only where a
    // choice exists: at setup (no store layout yet) and as the
    // answer to the ambiguous layout's question.
    const chosen: CavernMode | undefined = requestedMode === 'phext' || requestedMode === 'native' ? requestedMode : undefined;
    const resolution: ModeResolution = target.state === 'cavern' && 'mode' in target
      ? { mode: target.mode as ModeResolution['mode'], source: (target as any).modeSource ?? 'none' }
      : await resolveMode(target.path);
    let mode: CavernMode;
    if (resolution.mode === 'ambiguous') {
      if (!chosen) fail('This Cavern holds both a phext store (cavern.phext) and a disk knowledge home (.mutable/mutable.db), and no recorded mode says which copy is current. Choose which copy Mutable should use.');
      mode = chosen;
      // The user's answer becomes the marker (§2.4) — recorded
      // BEFORE the open, because it is the user's act rather than
      // a derivation, and because the knowledge layer's own mode
      // resolution must see the record while the open proceeds.
      // (A derived mode, by contrast, is written only after a
      // successful open, so a failed open leaves the folder
      // byte-identical.)
      await writeStateRecord(target.path, mode, {});
    } else if (resolution.mode === 'none') {
      mode = chosen ?? 'phext';
    } else {
      mode = resolution.mode;
    }
    if (mode === 'phext') await generateIfChosenPhext(target.path);
    switching = true;
    let next: ReturnType<typeof stores> | undefined;
    try {
      if (requests) await waitForDrain();
      // Establish/open with the existing SQLite foundation; no replacement metadata.
      next = stores(target.path, mode);
      await next.phextReady;
      const established = await next.sql.establish('.');
      const selected: Cavern = { path: target.path, name: target.name, cavernGuid: established.vaultGuid, session: randomUUID(), mode };
      const assetRecovery = await next.activateAssets(selected);
      if (assetRecovery?.diagnostics.length) console.warn('Managed asset recovery requires review:', assetRecovery.diagnostics);
      await persist({ lastCavernPath: selected.path, recentCaverns: [
        // The mode rides the recent entry as a display cache only;
        // the Cavern's own record (written below) is authoritative.
        { path: selected.path, name: selected.name, cavernGuid: selected.cavernGuid, mode: selected.mode },
        ...preferences.recentCaverns.filter(c => c.cavernGuid !== selected.cavernGuid && c.path !== selected.path),
      ].slice(0, 8) });
      await runtime?.close();
      runtime = next; next = undefined; current = selected; recovery = undefined;
      // Cavern-scoped state lives in the Cavern's own state record —
      // in phext mode the L7 record inside the phext (a migration's
      // migratedUtc, written by the migration, is spread-preserved);
      // in native mode `.mutable/cavern-state.json`. The recorded
      // mode is written/refreshed here, on a successful open, which
      // is also where a derived mode becomes a recorded one.
      // `caverns.json` stays server installation state. Best-effort:
      // a state record must never fail an open.
      try {
        await writeStateRecord(selected.path, mode, {
          cavernGuid: selected.cavernGuid, lastOpenedUtc: new Date().toISOString(),
        }, mode === 'phext' ? runtime.phextVfs : undefined);
      } catch (error) { console.warn('Cavern state record was not updated:', error); }
      return { current, alreadyCavern: target.state === 'cavern' };
    } finally { await next?.close(); switching = false; }
  };
  const view = async () => ({ current, recovery, recentCaverns: preferences.recentCaverns, index: await runtime?.status() });
  const route = (method: 'get' | 'post', name: string, action: (req: any) => Promise<any>) => router[method](name, async (req, res) => {
    try { res.json({ Success: true, Data: await action(req) }); }
    catch (error) { res.status((error as any).status || 409).json({ Success: false, Error: (error as Error).message }); }
  });
  route('post', '/startup', () => serial(async () => {
    await load();
    if (!current && preferences.lastCavernPath && !recovery) {
      try {
        const target = await inspect(preferences.lastCavernPath);
        if (target.state !== 'cavern') fail('The previous Cavern is missing or no longer contains Mutable infrastructure.');
        await establish(target.path, 'open');
      } catch (error) { recovery = { path: preferences.lastCavernPath, error: (error as Error).message }; }
    }
    return view();
  }));
  route('get', '/status', async () => { await load(); return view(); });
  route('post', '/inspect', req => inspect(req.body.path));
  route('post', '/establish', req => serial(async () => ({ ...await establish(req.body.path, req.body.intent, req.body.confirmed === true, req.body.mode), ...await view() })));
  // Close the current Cavern without opening another. The Cavern
  // menu's Upgrade to Phext composes close → /migrate → establish;
  // lastCavernPath is untouched, so a later startup restores it.
  route('post', '/close', () => serial(async () => {
    await runtime?.close();
    runtime = undefined; current = undefined;
    return view();
  }));
  route('post', '/index', req => serial(async () => {
    if (!runtime || !current || req.body.session !== current.session) fail('The current Cavern changed.');
    return runtime.index(req.body.policy);
  }));
  route('post', '/select-folder', async () => {
    try {
      let selected: string;
      if (process.platform === 'darwin') selected = (await run('osascript', ['-e', 'POSIX path of (choose folder with prompt "Choose a folder for Mutable OS")'])).stdout;
      else if (process.platform === 'win32') selected = (await run('powershell.exe', ['-NoProfile', '-STA', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; $picker = New-Object System.Windows.Forms.FolderBrowserDialog; if ($picker.ShowDialog() -eq "OK") { $picker.SelectedPath }'])).stdout;
      else selected = (await run('zenity', ['--file-selection', '--directory', '--title=Choose a folder for Mutable OS'])).stdout;
      return { path: selected.trim() || undefined };
    } catch (error) {
      if (String((error as any).stderr).includes('(-128)') || (process.platform === 'linux' && (error as any).code === 1)) return { cancelled: true };
      fail('The system folder picker could not open. Enter the folder path below.');
    }
  });
  route('post', '/reveal', async () => {
    if (!current) fail('Choose a Cavern first.');
    await run(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open', [current.path]);
    return { revealed: true };
  });
  // ---- PhextVFS Phase 5: the exit ramps (migration, export,
  // download, open-from-phext). The work itself lives in
  // server/phext-cavern-transfer.mjs, loaded by URL like the other
  // phext modules. /migrate is the explicit, strict form for a
  // closed Cavern and, since mode selection, the non-destructive
  // upgrade: it generates the phext and records the mode inside
  // it, leaving the native tree untouched. Download and the
  // settings bundle are phext-mode features and refuse by name in
  // a native Cavern (design §3.2).
  const NATIVE_MODE_REFUSAL = 'This Cavern is in Native mode; upgrade it to Phext to use this.';
  const requirePhextMode = () => { if (runtime?.mode !== 'phext') fail(NATIVE_MODE_REFUSAL); };
  const transferModule = () => import(pathToFileURL(path.resolve('server/phext-cavern-transfer.mjs')).href);
  route('post', '/migrate', req => serial(async () => {
    const target = resolve(req.body.path);
    if (current?.path === target) fail('Close the Cavern before migrating it.');
    const inspected = await inspect(target);
    if (inspected.state !== 'cavern') fail('Only an established disk-mode Cavern can be migrated.');
    const transfer = await transferModule();
    return transfer.migrateCavernToPhext({ root: target, openVfs: PhextVFS });
  }));
  route('post', '/export-phext', req => serial(async () => {
    const source = resolve(req.body.path);
    const destination = resolve(req.body.destination);
    const transfer = await transferModule();
    return transfer.exportPhextCavernToDisk({ phextPath: path.join(source, 'cavern.phext'), openVfs: PhextVFS, destination });
  }));
  router.get('/download', async (req, res) => {
    try {
      if (!current || !runtime) fail('Choose a Cavern first.');
      requirePhextMode();
      await runtime.phextReady;
      const vfs = runtime.phextVfs!;
      // Download serves the CURRENT state: flush first, then read
      // the phext from disk. The seal is produced from those
      // uncompressed bytes, at export time only (safe model).
      vfs.flush();
      const bytes = await fs.readFile(path.join(current.path, 'cavern.phext'));
      const format = req.query.format === 'xz' ? 'xz' : 'phext';
      let body: Buffer = bytes;
      let filename = `${current.name}.phext`;
      if (format === 'xz') {
        const transfer = await transferModule();
        body = await transfer.sealPhext(bytes);
        filename = `${current.name}.phext.xz`;
      }
      res.set({
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
        'X-Cavern-Guid': current.cavernGuid,
        'X-Cavern-Format': format,
        'X-Cavern-Phext-Bytes': String(bytes.length),
        'X-Cavern-Phext-Sha256': createHash('sha256').update(bytes).digest('hex'),
        ...(format === 'xz' ? { 'X-Cavern-Sealed-Bytes': String(body.length) } : {}),
      });
      res.send(body);
    } catch (error) {
      res.status((error as any).status || 409).json({ Success: false, Error: (error as Error).message });
    }
  });
  // Settings bundle (audit Part 2): capture is an explicit user
  // action — the client sends the five domains' current values,
  // the whole payload is validated before anything is written,
  // and the L7 /.control/settings tree is rewritten in the open
  // Cavern's phext. The read route returns the shipped copy for
  // viewing; opening a Cavern never imports it.
  const settingsModule = () => import(pathToFileURL(path.resolve('server/phext-settings.mjs')).href);
  route('post', '/settings/capture', req => serial(async () => {
    if (!current || !runtime) fail('Choose a Cavern first.');
    requirePhextMode();
    await runtime.phextReady;
    const settings = await settingsModule();
    const bundle = settings.validateSettingsCapture(req.body?.settings);
    const outcome = settings.writeSettingsBundle(runtime.phextVfs!, bundle);
    return { settings: { updatedUtc: outcome.updatedUtc, fields: outcome.written } };
  }));
  router.get('/settings', async (_req, res) => {
    try {
      if (!current || !runtime) fail('Choose a Cavern first.');
      requirePhextMode();
      await runtime!.phextReady;
      const settings = await settingsModule();
      res.json({ Success: true, Data: { settings: settings.readSettingsBundle(runtime!.phextVfs!) } });
    } catch (error) {
      res.status((error as any).status || 409).json({ Success: false, Error: (error as Error).message });
    }
  });
  const phextUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024 * 1024, files: 1 } }).single('phext');
  router.post('/open-phext', (req, res) => {
    phextUpload(req, res, error => {
      if (error) { res.status(409).json({ Success: false, Error: error.message }); return; }
      void serial(async () => {
        const file = (req as any).file as { buffer: Buffer; originalname: string } | undefined;
        if (!file) fail('Choose a .phext or .phext.xz file to open.', 400);
        const target = resolve((req.body as any)?.target);
        const transfer = await transferModule();
        const installed = await transfer.installPhextIntoFolder({
          bytes: file.buffer, filename: file.originalname, targetDir: target, openVfs: PhextVFS,
        });
        const opened = await establish(target, 'open');
        return { ...opened, ...(await view()), vaultGuid: installed.vaultGuid, sealed: installed.sealed };
      }).then(data => res.json({ Success: true, Data: data }))
        .catch(e => res.status((e as any).status || 409).json({ Success: false, Error: (e as Error).message }));
    });
  });
  const middleware: RequestHandler = (req, res, next) => {
    if (!runtime || !current || switching) { res.status(409).json({ Success: false, Error: 'Establish a Cavern before entering Mutable OS.' }); return; }
    if (req.header('X-Mutable-Cavern') !== current.session) { res.status(409).json({ Success: false, Error: 'The current Cavern changed. Reopen Mutable OS.' }); return; }
    requests++;
    let finished = false;
    const finish = () => { if (finished) return; finished = true; if (--requests === 0) { drain?.(); drain = undefined; } };
    res.once('finish', finish); res.once('close', finish);
    runtime.api(req, res, next);
  };
  return { router, middleware, current: () => current,
    attachments(session:string) {
      const selected=current,active=runtime,services=active?.attachmentServices();
      const check=()=>{if(!selected||!active||!services||switching||current!==selected||runtime!==active||session!==selected.session)throw Error('Attachment Vault/session changed. Reopen the Document.');};
      check();return {...services!,cavernId:selected!.cavernGuid,session,check};
    },
    async close() {
    // Bounded the same way as the drain wait (H1): a serial action
    // that never settles must not hang shutdown forever either.
    let settled = false;
    await Promise.race([
      tail.then(() => { settled = true; }),
      new Promise<void>(resolve => setTimeout(resolve, drainTimeoutMs)),
    ]);
    if (!settled) console.warn(`Cavern lifecycle close: the serial queue was still busy after ${drainTimeoutMs} ms; closing anyway.`);
    await runtime?.close();
  } };
}
