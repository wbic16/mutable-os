import { describe, expect, it } from 'vitest';
import { decodeBlockTree } from '../../block-tree/codecs';
import { resourceToRepository } from '../../history/durable-core';
import { captureNative, decodeNative, nativeText } from '../../persistence/native-resource';
import { portalBlockChoices, portalMetadataOwner, readPortalLibrary, resolvePortalBlock, type PortalLibrary } from './model';

const library: PortalLibrary = {
  version: 1,
  definitions: [{ id: 'P', title: 'Entry', target: { documentId: 'source', blockId: 'paragraph' } }],
  clusters: [
    { id: 'C', name: 'Bibliography', members: [{ portalId: 'P', x: 30, y: 40, width: 320 }] },
    { id: 'C2', name: 'Sources', members: [{ portalId: 'P', x: 0, y: 130, width: 420 }] },
  ],
};

describe('Document-owned Portal arrangements', () => {
  it('round-trips through actual native Document bytes with separate cluster positions and durable target identity', () => {
    const owner = decodeBlockTree({
      id: 'owner',
      type: 'document-block',
      metadata: { documentId: 'owner', flintPortals: library },
    }).state;
    const written = nativeText(captureNative(owner, 'owner'));
    const restored = resourceToRepository(decodeNative(new TextEncoder().encode(written)));
    const source = restored.contents[restored.placements[restored.rootPlacementKey].contentKey];
    expect(readPortalLibrary((source.payload.metadata as any).flintPortals)).toEqual(library);
    expect(Object.keys(restored.contents)).toHaveLength(1);
  });
  it('declines invalid, future and dangling authored data', () => {
    for (const invalid of [
      { ...library, version: 2 },
      { ...library, futureField: true },
      { ...library, definitions: [] },
      { ...library, definitions: [...library.definitions, ...library.definitions] },
      {
        ...library,
        clusters: [{ id: 'C', name: 'One', members: [{ portalId: 'P', x: Infinity, y: 0, width: 320 }] }],
      },
    ])
      expect(readPortalLibrary(invalid)).toBeUndefined();
  });
  it('limits selectors to whole text leaves in the selected resource, skips Portal subtrees and detects ambiguous identity', () => {
    const doc = decodeBlockTree({
      id: 'source',
      type: 'document-block',
      children: [
        { id: 'p', type: 'standoff-editor-block', text: 'primary' },
        {
          id: 'inner',
          type: 'document-block',
          children: [{ id: 'nested', type: 'standoff-editor-block', text: 'other resource' }],
        },
        {
          id: 'recursive',
          type: 'portal-block',
          children: [{ id: 'inside', type: 'standoff-editor-block', text: 'unsupported' }],
        },
      ],
    }).state;
    const choices = portalBlockChoices(doc, doc.placements[doc.rootPlacementKey].contentKey);
    expect(choices.map((r) => r.id)).toEqual(['p']);
    const ambiguous = [
      { ...choices[0], placementId: 'a' },
      { ...choices[0], placement: 'second', placementId: 'b' },
    ];
    expect(resolvePortalBlock(ambiguous, { documentId: 'source', blockId: 'p' })).toBeUndefined();
    expect(resolvePortalBlock(ambiguous, { documentId: 'source', blockId: 'p', placementId: 'b' })).toBe('second');
  });
});

it('authorises only the arrangement field for bounded canonical updates and their inverse',()=>{
  const state=decodeBlockTree({id:'d',type:'document-block',metadata:{documentId:'d',title:'Before'}}).state;
  const owner=state.contents[state.placements[state.rootPlacementKey].contentKey];
  const next=structuredClone(owner);
  next.payload.metadata={...(next.payload.metadata as object),flintPortals:library};
  expect(portalMetadataOwner(state,[{kind:'put-content',record:next}])).toBe(owner.key);
  expect(portalMetadataOwner({...state,contents:{...state.contents,[owner.key]:next}},[{kind:'put-content',record:owner}])).toBe(owner.key);
  (next.payload.metadata as any).title='Another edit';
  expect(portalMetadataOwner(state,[{kind:'put-content',record:next}])).toBeUndefined();
});

it('keeps endpoint corrections inside a durable passage and retires a fully erased anchor',async()=>{
  const {mapStandoffPropertiesForReplacement:map}=await import('../../interchange/ranges');
  const p={id:'p',type:'portal/passage',start:4,end:7};
  expect(map([p],7,8,1,[])).toEqual([p]);
  expect(map([p],4,5,2,[])).toEqual([{...p,end:8}]);
  expect(map([p],4,8,3,[])).toEqual([{...p,end:6}]);
  expect(map([p],4,8,0,[])).toEqual([]);
  expect(map([p],4,4,2,[])).toEqual([{...p,start:6,end:9}]);
  expect(map([p],8,8,1,[])).toEqual([p]);
});
