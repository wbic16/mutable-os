import { copyFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Keep native addons external and SQL adjacent to the worker. No browser imports or auto-start.
const source = new URL('../src/knowledge-sqlite/', import.meta.url);
const destination = new URL('../dist/server/knowledge-sqlite/', import.meta.url);
for (const name of ['client.mjs', 'vault-scope.mjs', 'paths.mjs', 'foundation.mjs', 'schema.mjs', 'cache.mjs', 'reconcile.mjs', 'entities.mjs', 'scholarly.mjs', 'encyclopedia.mjs', 'iiif.mjs', 'resources.mjs', 'deterministic.mjs', 'semantics.mjs', 'entity-resolution.mjs', '../features/pipelines/identity-contract.mjs', '../feature-api/entity-enrichment-validation.mjs', 'canonical-ledger.mjs', 'propositions.mjs', 'cardex.mjs', 'cardex-query.mjs', 'entity-display.mjs', 'cardex-regex-worker.mjs', '../features/cardex/validation.mjs', '../interchange/inline-values.mjs',
  'migrations/mutable/0001-foundation.sql', 'migrations/mutable/0002-semantic-knowledge.sql', 'migrations/mutable/0003-scholarly-identities.sql', 'migrations/mutable/0004-encyclopedia.sql', 'migrations/mutable/0005-iiif.sql', 'migrations/mutable/0006-resources.sql', 'migrations/mutable/0007-deterministic-academic.sql', 'migrations/mutable/0008-propositions.sql', 'migrations/mutable/0009-cardex.sql', 'migrations/mutable/0010-cardex-soft-delete.sql', 'migrations/mutable/0011-shared-cache.sql', 'migrations/mutable/0012-document-entity-associations.sql', 'migrations/mutable/0013-retired-mentions.sql', 'migrations/audit/0001-foundation.sql']) {
  const target = new URL(name, destination);
  await mkdir(new URL('.', target), { recursive: true });
  await copyFile(new URL(name, source), target);
}
// Phext band (wbic16/mutable-os): the phext foundation modules ride the same
// copy step, in their own loop after upstream's lists, so upstream churn on
// those lists never collides with the band's additions (sync fix, 2026-12-01).
for (const name of ['advisory-lock.mjs', 'phext-registry.mjs', 'phext-store.mjs', 'phext-ledger.mjs', 'phext-foundation.mjs', 'phext-convert.mjs']) {
  const target = new URL(name, destination);
  await mkdir(new URL('.', target), { recursive: true });
  await copyFile(new URL(name, source), target);
}
const codecTarget = new URL('../history/preplan-spike/authored-values.mjs', destination);
await mkdir(new URL('.', codecTarget), { recursive: true });
await copyFile(new URL('../history/preplan-spike/authored-values.mjs', source), codecTarget);
await build({entryPoints:[fileURLToPath(new URL('worker-entry.mjs',source))],outfile:fileURLToPath(new URL('worker.mjs',destination)),bundle:true,platform:'node',format:'esm',target:'node22',external:['better-sqlite3','fs-ext']});
await build({entryPoints:[fileURLToPath(new URL('../server/sqlite-saved-indexer.ts',import.meta.url))],outfile:fileURLToPath(new URL('../dist/server/sqlite-saved-indexer.js',import.meta.url)),bundle:true,platform:'node',format:'esm',target:'node22',external:['fs-ext']});
await build({entryPoints:[fileURLToPath(new URL('../server/sqlite-knowledge-host.ts',import.meta.url))],outfile:fileURLToPath(new URL('../dist/server/sqlite-knowledge-host.js',import.meta.url)),bundle:true,platform:'node',format:'esm',target:'node22',external:['fs-ext','express'],plugins:[{name:'host-owned-worker-client',setup(b){b.onResolve({filter:/knowledge-sqlite\/client\.mjs$/},()=>({path:'./knowledge-sqlite/client.mjs',external:true}));}}]});
await build({entryPoints:[fileURLToPath(new URL('../server/legacy-codex-import.ts',import.meta.url))],outfile:fileURLToPath(new URL('../dist/server/mutable-legacy-import.mjs',import.meta.url)),bundle:true,platform:'node',format:'esm',target:'node22',external:['fs-ext','express','better-sqlite3'],plugins:[{name:'import-owned-worker-client',setup(b){b.onResolve({filter:/knowledge-sqlite\/client\.mjs$/},()=>({path:'./knowledge-sqlite/client.mjs',external:true}));}}]});

// Internal derived retrieval service: plain worker modules, native addon resolved at runtime.
await build({entryPoints:[fileURLToPath(new URL('../server/retrieval-saved-source.mjs',import.meta.url))],outfile:fileURLToPath(new URL('../dist/server/retrieval/saved-source.mjs',import.meta.url)),bundle:true,platform:'node',format:'esm',target:'node22',external:['fs-ext']});
for(const name of ['client.mjs','worker.mjs','store.mjs','consent.mjs','profile.mjs','provider.mjs','passages.mjs']){
 const target=new URL('../dist/server/retrieval/'+name,import.meta.url);await mkdir(new URL('.',target),{recursive:true});
 await copyFile(new URL('../src/retrieval/'+name,import.meta.url),target);
}
await build({entryPoints:[fileURLToPath(new URL('../server/retrieval-host.ts',import.meta.url))],outfile:fileURLToPath(new URL('../dist/server/retrieval-host.js',import.meta.url)),bundle:true,platform:'node',format:'esm',target:'node22',external:['express'],plugins:[{name:'retrieval-owned-worker-client',setup(b){b.onResolve({filter:/retrieval\/client\.mjs$/},()=>({path:'./retrieval/client.mjs',external:true}));}}]});
