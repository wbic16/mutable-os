// @vitest-environment node
import { it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { decodeBlockTree } from '../block-tree/codecs';
import { captureNative, nativeBytes } from '../persistence/native-resource';
import { projectSaved } from './saved-projection';
import { migrate } from './schema.mjs';
import { reconcile, readProjection } from './reconcile.mjs';
import { sqlSavedFacts } from './saved-facts';
import { DEFAULT_POLICY } from '../knowledge/policy';
import { planPassages } from '../retrieval/passages.mjs';
import { ghostSlot } from '../features/ghosts/model';

it('keeps historical entity targets addressable while excluding them from active facts, FTS and RAG', async () => {
  const vault = '3143076c-3d5a-4363-81bd-cdbaa84a2fe0';
  const state = decodeBlockTree({
    id: 'doc',
    type: 'document-block',
    children: [{ id: 'p', type: 'standoff-editor-block', text: 'Today' }],
    relation: {
      [ghostSlot]: {
        id: 'registry',
        type: 'container-block',
        children: [
          {
            id: 'g',
            type: 'standoff-editor-block',
            text: 'Yesterday',
            metadata: { ghost: { sourceDocumentId: 'doc', sourceBlockId: 'p', retiredAt: '2026-11-30' } },
            standoffProperties: [
              { id: 'e', type: 'codex/entity-reference', value: 'old-entity', start: 0, end: 8 },
            ],
          },
        ],
      },
    },
  }).state;
  const saved = await projectSaved(nativeBytes(captureNative(state, 'doc')), vault);
  const db = new Database(':memory:');
  try {
    migrate(db, 'mutable', { fresh: true, vaultGuid: vault });
    reconcile(db, saved, { path: 'Document.ink', contentHash: saved.contentHash }, null);
    expect(db.prepare('SELECT isRetired,targetEntityGuid FROM StandoffProperty').all()).toEqual([
      { isRetired: 1, targetEntityGuid: 'old-entity' },
    ]);
    expect(db.prepare("SELECT rowid FROM BlockSearch WHERE BlockSearch MATCH 'Yesterday'").all()).toEqual([]);
    const facts = await sqlSavedFacts(db, {
      resourceId: 'doc',
      path: 'Document.ink',
      byteHash: saved.contentHash,
      policy: DEFAULT_POLICY,
    });
    expect(facts.facts.mentions).toEqual([]);
    expect(planPassages(readProjection(db, 'doc')).map((c: any) => c.text)).toEqual(['Today']);
  } finally {
    db.close();
  }
});
