import { expect, it } from 'vitest';
import { DrawerInteraction } from './interaction';

it('resolves grouped diamonds, separate anchor identities and detached entries without inspecting unrelated geometry', () => {
  const scope = new DrawerInteraction();
  const diamond = document.createElement('button'), second = document.createElement('button');
  const firstEntry = document.createElement('article'), otherEntry = document.createElement('article');
  scope.register(diamond,'anchor',[{resource:'ghost-A',relationship:'anchor-1'},{resource:'ghost-B',relationship:'anchor-2'}]);
  scope.register(second,'anchor',[{resource:'ghost-A',relationship:'anchor-3'}]);
  scope.register(firstEntry,'entry',[{resource:'ghost-A',relationship:'anchor-1'},{resource:'ghost-A',relationship:'anchor-3'}]);
  scope.register(otherEntry,'entry',[{resource:'ghost-B',relationship:'anchor-2'}]);
  for (let i=0;i<1000;i++) {
    const el = document.createElement('button');
    el.getBoundingClientRect = () => {throw Error('Unrelated geometry read');};
    scope.register(el,'anchor',[{resource:'unrelated-'+i,relationship:'anchor-'+i}]);
  }
  const matches = () => scope.counterparts(scope.active[0]()!).map(e=>e.element);
  diamond.dispatchEvent(new Event('pointerenter'));
  expect(matches()).toEqual([firstEntry,otherEntry]);
  firstEntry.dispatchEvent(new Event('pointerenter'));
  expect(matches()).toEqual([diamond,second]);
  scope.pulse('ghost-A','entry','anchor-3');
  expect(matches()).toEqual([second]);
  scope.register(firstEntry,'entry',[]);
  expect(scope.active[0]()).toBeUndefined();
  diamond.dispatchEvent(new Event('focusin'));
  expect(matches()).toEqual([otherEntry]);
  scope.remove(otherEntry);
  expect(matches()).toEqual([]);
  scope.remove(diamond);
  expect(scope.active[0]()).toBeUndefined();
});
