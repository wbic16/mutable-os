import { For, Show, createMemo } from 'solid-js';
import { displaced, setJotting, type Trail } from './model';
import type { ResearchController } from './controller';
export function TrailPanel(p: { desk: ResearchController }) {
  const d = p.desk,
    l = d.library,
    t = () => l().trail(),
    w = () => l().waypoint(l().selected());
  const index = () => t()?.stops.findIndex((s) => s.id === d.current()) ?? -1;
  const byStop = (id: string) => l().waypoint(id)?.title || 'Missing Waypoint';
  function shift(tr: Trail, i: number, n: number) {
    const stops = tr.stops.slice();
    const [v] = stops.splice(i, 1);
    stops.splice(i + n, 0, v);
    l().put({ ...tr, stops });
  }
  function savePoints() {
    return Promise.all(
      l()
        .waypoints()
        .filter((v) => l().dirty(v.id))
        .map((v) => l().save(v.id)),
    );
  }
  const visits = createMemo(() => t()?.stops.map((s) => s.id) ?? []);
  return (
    <aside class="research-panel" aria-label="Research navigation">
      <header>
        <strong>Research trails</strong>
        <button title="Close research" aria-label="Close research" onClick={() => d.show(false)}>
          ×
        </button>
      </header>
      <label>
        Trail{' '}
        <select
          aria-label="Active Trail"
          value={l().active()}
          onChange={(e) => d.resume(e.currentTarget.value)}
        >
          <option value="">No active Trail</option>
          <For each={l().trails()}>
            {(v) => (
              <option value={v.id} selected={v.id === l().active()}>
                {v.title || 'Untitled Trail'}
              </option>
            )}
          </For>
        </select>
      </label>
      <button onClick={() => d.resume(l().start().id)}>New Trail</button>
      <Show when={t()}>
        {(tr) => (
          <>
            <label>
              Title
              <input
                aria-label="Trail title"
                value={tr().title}
                maxLength={1024}
                onChange={(e) => l().put({ ...tr(), title: e.currentTarget.value })}
              />
            </label>
            <label>
              Description
              <textarea
                value={tr().description}
                maxLength={16000}
                onChange={(e) => l().put({ ...tr(), description: e.currentTarget.value })}
              />
            </label>
            <button disabled={!l().dirty(tr().id)} onClick={() => d.run(() => l().save(tr().id))}>
              Save Trail
            </button>
            <button disabled={!visits().length} onClick={() => d.run(d.openTrail)}>
              Open Trail in Scroll
            </button>
            <h3>Traverse</h3>
            <div class="trail-navigation">
              <button disabled={!visits().length} onClick={() => d.visit(visits()[0])}>
                First
              </button>
              <button disabled={index() <= 0} onClick={() => d.visit(visits()[index() - 1])}>
                Previous
              </button>
              <button
                disabled={index() + 1 >= visits().length}
                onClick={() => d.visit(visits()[index() + 1])}
              >
                Next
              </button>
            </div>
            <ol>
              <For each={visits()}>
                {(id, i) => {
                  const stop = () => tr().stops[i()],
                    to = () => visits()[i() + 1];
                  return (
                    <li
                      data-current={d.current() === id}
                      onPointerEnter={() => d.highlight(id)}
                      onPointerLeave={() => d.highlight('')}
                      onFocusIn={() => d.highlight(id)}
                      onFocusOut={() => d.highlight('')}
                    >
                      <button class="trail-stop" onClick={() => d.visit(id)}>
                        {i() + 1}. {byStop(stop()?.waypointId)}
                      </button>
                      <div>
                        <button
                          title="Move stop earlier" aria-label="Move stop earlier"
                          disabled={!i()}
                          onClick={() => shift(tr(), i(), -1)}
                        >
                          ↑
                        </button>
                        <button
                          title="Move stop later" aria-label="Move stop later"
                          disabled={!to()}
                          onClick={() => shift(tr(), i(), 1)}
                        >
                          ↓
                        </button>
                        <button
                          aria-label="Remove stop"
                          onClick={() => l().put({ ...tr(), stops: tr().stops.filter((s) => s.id !== id) })}
                        >
                          Remove
                        </button>
                      </div>
                      <Show when={to()}>
                        <input
                          aria-label={'Jotting after stop ' + (i() + 1)}
                          placeholder="Jotting to next stop"
                          maxLength={16000}
                          value={tr().jottings.find((j) => j.from === id && j.to === to())?.text ?? ''}
                          onChange={(e) => l().put(setJotting(tr(), id, to(), e.currentTarget.value))}
                        />
                      </Show>
                    </li>
                  );
                }}
              </For>
            </ol>
            <Show when={displaced(tr()).length}>
              <details>
                <summary>Displaced jottings ({displaced(tr()).length})</summary>
                <For each={displaced(tr())}>
                  {(j) => (
                    <p title={j.from + ' → ' + j.to}>
                      {j.text}
                      <button
                        disabled={
                          index() < 0 ||
                          !visits()[index() + 1] ||
                          !!tr().jottings.find(
                            (v) => v.from === d.current() && v.to === visits()[index() + 1],
                          )
                        }
                        onClick={() =>
                          l().put(
                            setJotting(
                              setJotting(tr(), j.from, j.to, ''),
                              d.current(),
                              visits()[index() + 1],
                              j.text,
                            ),
                          )
                        }
                      >
                        Use after current stop
                      </button>
                    </p>
                  )}
                </For>
              </details>
            </Show>
          </>
        )}
      </Show>
      <h3>Waypoint library</h3>
      <select
        aria-label="Global Waypoints"
        value={l().selected()}
        onChange={(e) => l().select(e.currentTarget.value)}
      >
        <option value="">Choose Waypoint</option>
        <For each={l().waypoints()}>
          {(v) => (
            <option value={v.id} selected={v.id === l().selected()}>
              {v.title}
              {v.retired ? ' (retired)' : ''}
            </option>
          )}
        </For>
      </select>
      <Show when={w()}>
        {(point) => (
          <>
            <label>
              Name
              <input
                data-save-waypoint
                aria-label="Waypoint name"
                maxLength={1024}
                value={point().title}
                onChange={(e) => l().put({ ...point(), title: e.currentTarget.value })}
              />
            </label>
            <label>
              Comment
              <textarea
                data-save-waypoint
                value={point().description}
                maxLength={16000}
                onChange={(e) => l().put({ ...point(), description: e.currentTarget.value })}
              />
            </label>
            <button disabled={point().retired} onClick={() => l().append(point())}>
              Append visit
            </button>
            <button
              disabled={!t() || index() < 0 || point().retired}
              onClick={() => l().append(point(), t(), index())}
            >
              Insert before current
            </button>
            <button onClick={() => d.revealPoint(point())}>Reveal Waypoint</button>
            <button onClick={d.relink}>Relink Waypoint</button>
            <button onClick={() => l().put({ ...point(), retired: !point().retired })}>
              {point().retired ? 'Restore Waypoint' : 'Retire Waypoint'}
            </button>
          </>
        )}
      </Show>
      <button
        disabled={
          !l()
            .waypoints()
            .some((v) => l().dirty(v.id))
        }
        onClick={() => d.run(savePoints)}
      >
        Save Waypoints
      </button>
      <Show when={l().unreadable().length}>
        <details>
          <summary>Unreadable research files ({l().unreadable().length})</summary>
          {l().unreadable().join(', ')}
        </details>
      </Show>
      <output role="status">{d.notice()}</output>
    </aside>
  );
}
