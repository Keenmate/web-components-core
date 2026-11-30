/**
 * A tiny, runner-agnostic event recorder for the §12.5 events model — assert
 * what a component `emit`-ted without pulling in a mocking library: the DOM events
 * and, optionally, the `on<Name>` twin calls, in ONE ordered log.
 */

import { defaultEventProperty } from '../element/events.js';
import { registerRestore } from './registry.js';

/** One entry of {@link EventSpy.log}: a DOM event or an `on<Name>` twin call. */
export interface EventLogEntry {
  /** `'twin'` — the `on<Name>` property was called; `'event'` — the DOM event reached the target. */
  kind: 'twin' | 'event';
  /** The event name (`'ready'`, `'value-change'`). */
  name: string;
  /** The twin's argument / the event's `detail`. */
  detail: unknown;
}

/** The recording returned by {@link listen}. Live: the getters read the current state. */
export interface EventSpy<E extends Event = Event> {
  /** How many matching DOM events fired (every listened name). */
  readonly count: number;
  /** Every DOM event received, in order. */
  readonly events: readonly E[];
  /** Every DOM event's `detail`, in order. */
  readonly details: readonly unknown[];
  /** The most recent DOM event, or `undefined` if none fired. */
  readonly last: E | undefined;
  /** `detail` of the most recent DOM event (for `CustomEvent`s), else `undefined`. */
  readonly lastDetail: E extends CustomEvent<infer D> ? D | undefined : unknown;
  /** DOM events and (with `withTwins`) twin calls, interleaved in the order they happened. */
  readonly log: readonly EventLogEntry[];
  /** Stop listening and put back the twins as they were. Idempotent; `cleanup()` calls it. */
  stop(): void;
}

/** Options for {@link listen}. */
export interface ListenOptions extends AddEventListenerOptions {
  /**
   * Also record the `on<Name>` twin calls (SPEC §12.5) — the element's handler is wrapped (a
   * handler already assigned still runs) and put back by `stop()`. Twin names follow the default
   * `on` + PascalCase(name).
   */
  withTwins?: boolean;
}

/**
 * Record `names` (one or several) on `target` and return an {@link EventSpy}:
 *
 * ```ts
 * const spy = listen(el, ['ready', 'change'], { withTwins: true });
 * await mount(el);
 * expect(spy.log.map((e) => `${e.kind}:${e.name}`)).toEqual(['twin:ready', 'event:ready']);
 * ```
 */
export function listen<E extends Event = CustomEvent>(
  target: EventTarget,
  names: string | readonly string[],
  options: ListenOptions = {},
): EventSpy<E> {
  const { withTwins = false, ...listenerOptions } = options;
  const list = typeof names === 'string' ? [names] : [...names];
  const events: E[] = [];
  const log: EventLogEntry[] = [];
  const handler = (event: Event): void => {
    events.push(event as E);
    log.push({ kind: 'event', name: event.type, detail: (event as CustomEvent).detail });
  };
  for (const name of list) target.addEventListener(name, handler, listenerOptions);

  const restores: (() => void)[] = [];
  if (withTwins) {
    const host = target as unknown as Record<string, unknown>;
    for (const name of list) {
      const property = defaultEventProperty(name);
      const previous = host[property];
      const recorder = function (this: unknown, detail: unknown): unknown {
        log.push({ kind: 'twin', name, detail });
        return typeof previous === 'function' ? (previous as (d: unknown) => unknown).call(this, detail) : undefined;
      };
      host[property] = recorder;
      restores.push(() => {
        if (host[property] === recorder) host[property] = typeof previous === 'function' ? previous : null;
      });
    }
  }

  let isStopped = false;
  const spy = {
    get count() {
      return events.length;
    },
    get events() {
      return events;
    },
    get details() {
      return events.map((e) => (e as unknown as CustomEvent).detail);
    },
    get last() {
      return events[events.length - 1];
    },
    get lastDetail() {
      const last = events[events.length - 1] as unknown as CustomEvent | undefined;
      return last?.detail;
    },
    get log() {
      return log;
    },
    stop() {
      if (isStopped) return;
      isStopped = true;
      for (const name of list) target.removeEventListener(name, handler, listenerOptions);
      for (const restore of restores) restore();
      unregister();
    },
  } as EventSpy<E>;
  const unregister = registerRestore(() => spy.stop()); // cleanup() stops a spy the test left running
  return spy;
}

/**
 * Resolve with the next `name` event on `target` (e.g. `await waitForEvent(el, 'change')`).
 * Rejects after `timeout` ms (default 2000) so a missing event fails the test instead of
 * hanging it.
 */
export function waitForEvent<E extends Event = CustomEvent>(
  target: EventTarget,
  name: string,
  opts: { timeout?: number } = {},
): Promise<E> {
  const timeout = opts.timeout ?? 2000;
  return new Promise<E>((resolve, reject) => {
    const timer = setTimeout(() => {
      target.removeEventListener(name, onEvent);
      reject(new Error(`waitForEvent: no "${name}" event within ${timeout}ms`));
    }, timeout);
    function onEvent(event: Event): void {
      clearTimeout(timer);
      target.removeEventListener(name, onEvent);
      resolve(event as E);
    }
    target.addEventListener(name, onEvent);
  });
}
