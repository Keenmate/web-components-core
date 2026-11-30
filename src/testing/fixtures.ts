/**
 * Runner-agnostic DOM test fixtures for BlissElement-based components
 * (SPEC §12.7 "Testing utilities"). Pure DOM — no import of vitest/Playwright —
 * so the same helpers work under vitest + jsdom / happy-dom, a real browser, or any runner.
 * One `afterEach(() => { cleanup(); resetPageState(); })` per suite undoes everything:
 * the mounted elements, the stubs, the console captures and the page-wide state.
 */

import { sharedState, sharedStateKey } from '../global/shared-state.js';
import { runRestores, runUserTasks } from './registry.js';

/**
 * Monotonic counter for {@link uniqueTag} — deterministic, no `Math.random`. Page-wide,
 * so two copies of core (or a test that re-imports the module) never hand out the same tag.
 */
const tagSeq = (): { next: number } => sharedState(sharedStateKey('test-tag-seq'), () => ({ next: 0 }));

/**
 * A fresh, valid custom-element tag name (`prefix-N`). Use one per test so a
 * class defined in one test never clashes with another (`customElements.define`
 * throws on a duplicate tag).
 */
export function uniqueTag(prefix = 'bliss-test'): string {
  const seq = tagSeq();
  return `${prefix}-${seq.next++}`;
}

/**
 * Idempotent `customElements.define`: defines `tag` only if it isn't already,
 * so re-running a test file (watch mode) doesn't throw "already defined".
 * Throws when `tag` is already defined by a DIFFERENT class — the test would
 * otherwise silently run against the wrong one. Returns `tag` for chaining.
 */
export function defineOnce(tag: string, ctor: CustomElementConstructor): string {
  const defined = customElements.get(tag);
  if (!defined) customElements.define(tag, ctor);
  else if (defined !== ctor) {
    throw new Error(`defineOnce: <${tag}> is already defined by a different class — use uniqueTag() for a fresh tag`);
  }
  return tag;
}

// ── mount / cleanup ──────────────────────────────────────────────────────────

/** An attribute value for {@link mount}: `true` → present (`''`), `false` / `null` / `undefined` → absent, an object → JSON. */
export type MountAttributeValue = string | number | boolean | null | undefined | object;

/** Options for {@link mount}. */
export interface MountOptions {
  /** Attributes set BEFORE the element connects (`true` → `''`, `false` / `null` → left out, objects → JSON — no hand escaping). */
  attrs?: Readonly<Record<string, MountAttributeValue>>;
  /** Properties assigned BEFORE the element connects (input values, `on*` twins, callbacks). */
  props?: Readonly<Record<string, unknown>>;
  /** Where to append (default `document.body`). A detached parent is appended to `document.body` first. */
  parent?: Element;
}

/** Body children present when `/testing` loaded (a browser runner's own UI) — {@link cleanup} keeps them. */
const BASELINE: ReadonlySet<Node> = new Set(typeof document !== 'undefined' && document.body ? [...document.body.childNodes] : []);

/** A BlissElement from ANY copy of core (duck-typed: `destroy()` + `isDestroyed`). */
interface Destroyable extends Element {
  destroy(): void;
  readonly isDestroyed: boolean;
}

/** The settle / ready surface of a BlissElement (duck-typed). */
interface Settleable extends Element {
  whenSettled(): Promise<void>;
  readonly isReady?: boolean;
}

const isDestroyable = (el: Element): el is Destroyable =>
  typeof (el as Partial<Destroyable>).destroy === 'function' && typeof (el as Partial<Destroyable>).isDestroyed === 'boolean';

const isSettleable = (el: Element): el is Settleable => typeof (el as Partial<Settleable>).whenSettled === 'function';

function attributeText(value: MountAttributeValue): string | null {
  if (value === false || value === null || value === undefined) return null;
  if (value === true) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * Create (from a tag name or HTML markup) or take an element, set `attrs` and `props` on it
 * BEFORE it connects, append it (to `parent`, default `document.body`) and wait for its first
 * build: `await el.whenSettled()` plus the `ready` microtask, for a BlissElement (any copy of
 * core). A `defer`-held element isn't awaited — release it in the test. Everything appended
 * is removed (and BlissElements destroyed) by {@link cleanup}.
 *
 * ```ts
 * const el = await mount('km-editor', { attrs: { labels: { 'toolbar.bold': 'B' } }, props: { onChange } });
 * const field = await mount(document.createElement('div'));      // an engine host
 * const pre = document.createElement('web-multiselect');          // configure first, then mount
 * stubElementInternals(pre, { form });
 * await mount(pre);
 * ```
 */
export async function mount<K extends keyof HTMLElementTagNameMap>(tag: K, opts?: MountOptions): Promise<HTMLElementTagNameMap[K]>;
export async function mount<T extends Element = HTMLElement>(tagOrElement: string | T, opts?: MountOptions): Promise<T>;
export async function mount(source: string | Element, opts: MountOptions = {}): Promise<Element> {
  let el: Element | null;
  if (typeof source !== 'string') el = source;
  else if (source.trimStart().startsWith('<')) {
    const tpl = document.createElement('template');
    tpl.innerHTML = source;
    el = tpl.content.firstElementChild;
  } else el = document.createElement(source);
  if (!el) throw new Error('mount(): the markup produced no element');
  for (const [name, value] of Object.entries(opts.attrs ?? {})) {
    const text = attributeText(value);
    if (text === null) el.removeAttribute(name);
    else el.setAttribute(name, text);
  }
  if (opts.props) Object.assign(el, opts.props);
  const parent = opts.parent ?? document.body;
  if (!parent.isConnected) document.body.append(parent);
  parent.append(el);
  if (isSettleable(el)) {
    const isHeld = el.hasAttribute('defer') && el.isReady !== true;
    if (!isHeld) {
      await el.whenSettled();
      // `ready` fires on the microtask after the first build — a few ticks at most, never a hang
      // (a first build that threw never becomes ready).
      for (let i = 0; i < 10 && el.isReady === false; i++) await Promise.resolve();
    }
  }
  return el;
}

/**
 * Exercise the **pre-upgrade capture** path: create the element and set
 * properties on it while it is a plain `HTMLElement` (before its class is
 * defined), then define the class so the upgrade runs. A correct BlissElement
 * captures those pre-set properties and routes them through its setters on
 * upgrade. `tag` should be unique (see {@link uniqueTag}). `shouldConnect: false`
 * upgrades the element detached (`customElements.upgrade`) — the "upgrade before connect" order.
 */
export function mountBeforeUpgrade<T extends Element = Element>(
  tag: string,
  ctor: CustomElementConstructor,
  configure: (el: Record<string, unknown>) => void,
  opts: { parent?: Element; shouldConnect?: boolean } = {},
): T {
  if (typeof customElements !== 'undefined' && customElements.get(tag)) {
    // Already defined: createElement would construct it right away and the pre-upgrade path
    // this helper exists to test would silently not run.
    throw new Error(`mountBeforeUpgrade: <${tag}> is already defined — use a fresh uniqueTag()`);
  }
  const el = document.createElement(tag); // plain HTMLElement — not yet upgraded
  configure(el as unknown as Record<string, unknown>);
  if (opts.shouldConnect !== false) {
    const parent = opts.parent ?? document.body;
    if (!parent.isConnected) document.body.append(parent);
    parent.append(el);
  }
  defineOnce(tag, ctor); // in-DOM + define → upgrade runs the constructor now
  customElements.upgrade(el); // the detached case upgrades here; a no-op when already upgraded
  return el as unknown as T;
}

/** Every element under `root`, through open shadow roots, in document order. */
function* allElements(root: ParentNode): Generator<Element> {
  for (const el of Array.from(root.querySelectorAll('*'))) {
    yield el;
    if (el.shadowRoot) yield* allElements(el.shadowRoot);
  }
}

/**
 * Undo the test. In order: the `onCleanup()` registrations (newest first); every BlissElement
 * in `<body>` (any depth, open shadow roots included) is `destroy()`-ed and everything the test
 * added to `<body>` is removed; then every stub and
 * console capture `/testing` installed is restored. Every step runs even if one throws; the
 * errors are rethrown at the end. Call in `afterEach`, next to {@link resetPageState}.
 */
export function cleanup(): void {
  const errors: unknown[] = [];
  runUserTasks(errors);
  if (typeof document !== 'undefined' && document.body) {
    const body = document.body;
    for (const el of [...allElements(body)]) {
      if (!isDestroyable(el) || el.isDestroyed) continue;
      try {
        el.destroy();
      } catch (error) {
        errors.push(error);
      }
    }
    for (const node of [...body.childNodes]) if (!BASELINE.has(node)) node.remove();
  }
  runRestores(errors);
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, `cleanup(): ${errors.length} steps threw`);
}

// ── waits ────────────────────────────────────────────────────────────────────

/** Resolve after `count` microtasks (default 1) — e.g. BlissElement's coalesced flush, a `runAction` chain. */
export async function nextTick(count = 1): Promise<void> {
  for (let i = 0; i < count; i++) await Promise.resolve();
}

/** Resolve after one macrotask (`setTimeout(0)`) — async loads, aborts, promise chains across timers. */
export function nextTask(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** Resolve after `ms` milliseconds (a loader threshold, a debounce with real timers). */
export function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** Resolve after the next animation frame (real browsers; falls back to a macrotask). */
export function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });
}

/** Set by `stubAnimationFrames()` while it is installed: flushes the queued frames. */
let flushStubbedFrames: (() => void) | null = null;

/** @internal `stubAnimationFrames()` registers its flush (or `null` on restore). */
export function setFrameStub(flush: (() => void) | null): void {
  flushStubbedFrames = flush;
}

/**
 * Resolve once core's post-disconnect removal check has run — `removedCallback()` and the
 * removal watchers of an element detached before the call. Core checks on the next animation
 * frame (a macrotask without rAF or in a hidden tab); this waits past both. Under
 * `stubAnimationFrames()` it flushes the queued frames itself.
 */
export async function afterRemovalCheck(): Promise<void> {
  if (flushStubbedFrames) {
    flushStubbedFrames();
    await nextTask();
    return;
  }
  const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (typeof requestAnimationFrame === 'function' && !isHidden) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  else await nextTask();
  await nextTask();
}
