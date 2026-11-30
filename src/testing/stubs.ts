/**
 * Environment stubs for the APIs jsdom / happy-dom lack or can't drive: media queries, the
 * viewport size, ResizeObserver + layout sizes, animation frames, the clipboard and
 * ElementInternals (form association / validity). Each one is runner-agnostic and restored
 * by `cleanup()` (or its own `restore()`); install it BEFORE mounting the element that reads it.
 */

import { __resetElementSizeObservers } from '../environment/element-size.js';
import { __resetEnvironment } from '../environment/environment.js';
import { setFrameStub } from './fixtures.js';
import { registerRestore } from './registry.js';

/** Restore an own property of `target` as it was (or remove it when there was none). */
function snapshotProperty(target: object, key: PropertyKey): () => void {
  const had = Object.prototype.hasOwnProperty.call(target, key);
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  return () => {
    if (had && descriptor) Object.defineProperty(target, key, descriptor);
    else delete (target as Record<PropertyKey, unknown>)[key];
  };
}

/** Run `restore` once — manually or from `cleanup()`. */
function restorable(restore: () => void): () => void {
  let isDone = false;
  const once = (): void => {
    if (isDone) return;
    isDone = true;
    unregister();
    restore();
  };
  const unregister = registerRestore(once);
  return once;
}

// ── matchMedia ───────────────────────────────────────────────────────────────

/** A controllable `window.matchMedia` (see {@link stubMatchMedia}). */
export interface MatchMediaStub {
  /** Set a query's result; when it changes, its `change` listeners fire (like a real flip). */
  set(query: string, matches: boolean): void;
  /** Set several queries, then fire the changed ones. */
  setAll(queries: Readonly<Record<string, boolean>>): void;
  /** The current result of `query` (unknown queries: `false`). */
  matches(query: string): boolean;
  restore(): void;
}

/**
 * Replace `window.matchMedia` with a controllable one: every query answers from `queries`
 * (unknown → `false`), and `set()` fires `change` on the lists of that query
 * (`addEventListener('change')`, `addListener`, `onchange`). Core's environment snapshot is
 * reset so it reads the stub (install before mounting).
 */
export function stubMatchMedia(queries: Readonly<Record<string, boolean>> = {}): MatchMediaStub {
  const state = new Map<string, boolean>(Object.entries(queries));
  const lists = new Map<string, Set<MediaQueryList>>();
  const listeners = new WeakMap<MediaQueryList, Set<EventListenerOrEventListenerObject>>();
  const make = (query: string): MediaQueryList => {
    const own = new Set<EventListenerOrEventListenerObject>();
    const mql = {
      media: query,
      get matches() {
        return state.get(query) ?? false;
      },
      onchange: null as ((this: MediaQueryList, ev: MediaQueryListEvent) => unknown) | null,
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject | null) => {
        if (type === 'change' && listener) own.add(listener);
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject | null) => {
        if (type === 'change' && listener) own.delete(listener);
      },
      addListener: (listener: EventListener | null) => {
        if (listener) own.add(listener);
      },
      removeListener: (listener: EventListener | null) => {
        if (listener) own.delete(listener);
      },
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
    listeners.set(mql, own);
    let set = lists.get(query);
    if (!set) lists.set(query, (set = new Set()));
    set.add(mql);
    return mql;
  };
  const fire = (query: string): void => {
    const matches = state.get(query) ?? false;
    for (const mql of lists.get(query) ?? []) {
      const event = { type: 'change', matches, media: query } as unknown as MediaQueryListEvent;
      for (const listener of [...(listeners.get(mql) ?? [])]) {
        if (typeof listener === 'function') listener.call(mql, event);
        else listener.handleEvent(event);
      }
      mql.onchange?.call(mql, event);
    }
  };
  const restoreProperty = snapshotProperty(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: (query: string) => make(query) });
  __resetEnvironment();
  const restore = restorable(() => {
    restoreProperty();
    __resetEnvironment();
  });
  const setAll = (next: Readonly<Record<string, boolean>>): void => {
    const changed: string[] = [];
    for (const [query, matches] of Object.entries(next)) {
      if ((state.get(query) ?? false) !== matches) changed.push(query);
      state.set(query, matches);
    }
    for (const query of changed) fire(query);
  };
  return {
    set: (query, matches) => setAll({ [query]: matches }),
    setAll,
    matches: (query) => state.get(query) ?? false,
    restore,
  };
}

// ── viewport ─────────────────────────────────────────────────────────────────

/** A viewport size for {@link stubViewport}. */
export interface ViewportSize {
  width: number;
  height: number;
}

/** A controllable viewport size (see {@link stubViewport}). */
export interface ViewportStub {
  /** Change the size and dispatch `resize` on `window`. */
  set(size: Partial<ViewportSize>): void;
  restore(): void;
}

/** Set `window.innerWidth` / `innerHeight` (and `document.documentElement.clientWidth` / `clientHeight`); `set()` resizes and fires `resize`. */
export function stubViewport(size: ViewportSize): ViewportStub {
  const root = document.documentElement;
  const restores = [
    snapshotProperty(window, 'innerWidth'),
    snapshotProperty(window, 'innerHeight'),
    snapshotProperty(root, 'clientWidth'),
    snapshotProperty(root, 'clientHeight'),
  ];
  let current: ViewportSize = { ...size };
  const apply = (): void => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => current.width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => current.height });
    Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => current.width });
    Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => current.height });
  };
  apply();
  const restore = restorable(() => {
    for (const r of restores) r();
  });
  return {
    set(next) {
      current = { ...current, ...next };
      window.dispatchEvent(new Event('resize'));
    },
    restore,
  };
}

// ── ResizeObserver + element sizes ───────────────────────────────────────────

/** The stubbed `ResizeObserver` instances (see {@link stubResizeObserver}). */
export interface ResizeObserverStub {
  /** Every observer created while the stub is installed. */
  readonly observers: readonly StubResizeObserver[];
  /** Deliver an entry for each element to every observer watching it (its current {@link setElementSize} size). */
  trigger(...elements: Element[]): void;
  restore(): void;
}

/** One stubbed observer. */
export interface StubResizeObserver {
  readonly observed: ReadonlySet<Element>;
}

/** The size per element set by {@link setElementSize}. */
const sizes = new WeakMap<Element, { width: number; height: number }>();
/** The installed stub's delivery, or `null`. */
let deliver: ((elements: Element[]) => void) | null = null;

/**
 * Install a controllable `ResizeObserver` (jsdom ships none; happy-dom's never fires): an
 * observer delivers only when {@link setElementSize} resizes an element it watches or on
 * `trigger()` — synchronously, entries carrying `borderBoxSize` / `contentRect`. Core's shared
 * element-size observer is reset so it is rebuilt on the stub (install before mounting).
 */
export function stubResizeObserver(): ResizeObserverStub {
  const observers: (StubResizeObserver & { cb: ResizeObserverCallback; self: ResizeObserver })[] = [];
  class StubObserver {
    readonly observed = new Set<Element>();
    readonly #record: StubResizeObserver & { cb: ResizeObserverCallback; self: ResizeObserver };
    constructor(cb: ResizeObserverCallback) {
      this.#record = { observed: this.observed, cb, self: this as unknown as ResizeObserver };
      observers.push(this.#record);
    }
    observe(el: Element): void {
      this.observed.add(el);
    }
    unobserve(el: Element): void {
      this.observed.delete(el);
    }
    disconnect(): void {
      this.observed.clear();
    }
  }
  const entryOf = (target: Element): ResizeObserverEntry => {
    const size = sizes.get(target) ?? { width: 0, height: 0 };
    const box = [{ inlineSize: size.width, blockSize: size.height }];
    return {
      target,
      borderBoxSize: box,
      contentBoxSize: box,
      devicePixelContentBoxSize: box,
      contentRect: { x: 0, y: 0, top: 0, left: 0, width: size.width, height: size.height, right: size.width, bottom: size.height },
    } as unknown as ResizeObserverEntry;
  };
  const trigger = (elements: Element[]): void => {
    for (const observer of [...observers]) {
      const entries = elements.filter((el) => observer.observed.has(el)).map(entryOf);
      if (entries.length) observer.cb(entries, observer.self);
    }
  };
  const restoreProperty = snapshotProperty(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: StubObserver });
  __resetElementSizeObservers();
  deliver = trigger;
  const restore = restorable(() => {
    if (deliver === trigger) deliver = null;
    restoreProperty();
    __resetElementSizeObservers();
  });
  return {
    observers,
    trigger: (...elements) => trigger(elements),
    restore,
  };
}

/**
 * Give `el` a layout size — `offsetWidth` / `offsetHeight`, `clientWidth` / `clientHeight` and
 * `getBoundingClientRect()` — and, under {@link stubResizeObserver}, deliver the resize to the
 * observers watching it. Undone by `cleanup()`.
 */
export function setElementSize(el: Element, width: number, height: number): void {
  if (!sizes.has(el)) {
    const keys = ['offsetWidth', 'offsetHeight', 'clientWidth', 'clientHeight', 'getBoundingClientRect'] as const;
    const restores = keys.map((key) => snapshotProperty(el, key));
    restorable(() => {
      for (const r of restores) r();
      sizes.delete(el);
    });
  }
  sizes.set(el, { width, height });
  const size = (): { width: number; height: number } => sizes.get(el) ?? { width: 0, height: 0 };
  Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => size().width });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => size().height });
  Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => size().width });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => size().height });
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => {
      const { width: w, height: h } = size();
      return { x: 0, y: 0, top: 0, left: 0, width: w, height: h, right: w, bottom: h, toJSON: () => ({}) } as DOMRect;
    },
  });
  deliver?.([el]);
}

// ── animation frames ─────────────────────────────────────────────────────────

/** A controllable frame queue (see {@link stubAnimationFrames}). */
export interface AnimationFramesStub {
  /** Frames queued and not yet run. */
  readonly pending: number;
  /** Run the frames queued so far (one frame; callbacks they queue wait for the next flush). Returns how many ran. */
  flush(): number;
  restore(): void;
}

/**
 * Replace `requestAnimationFrame` / `cancelAnimationFrame` with a manual queue that runs only on
 * `flush()`. `{ isAvailable: false }` removes them instead (the no-rAF fallback paths).
 * `afterRemovalCheck()` flushes the queue itself.
 */
export function stubAnimationFrames(opts: { isAvailable?: boolean } = {}): AnimationFramesStub {
  const queue = new Map<number, FrameRequestCallback>();
  let seq = 0;
  const restores = [snapshotProperty(globalThis, 'requestAnimationFrame'), snapshotProperty(globalThis, 'cancelAnimationFrame')];
  const flush = (): number => {
    const batch = [...queue];
    queue.clear();
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const [, cb] of batch) cb(now);
    return batch.length;
  };
  if (opts.isAvailable === false) {
    Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, writable: true, value: undefined });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, writable: true, value: undefined });
  } else {
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      writable: true,
      value: (cb: FrameRequestCallback) => {
        queue.set(++seq, cb);
        return seq;
      },
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, writable: true, value: (id: number) => void queue.delete(id) });
    setFrameStub(flush);
  }
  const restore = restorable(() => {
    setFrameStub(null);
    for (const r of restores) r();
  });
  return {
    get pending() {
      return queue.size;
    },
    flush,
    restore,
  };
}

// ── clipboard ────────────────────────────────────────────────────────────────

/** A stubbed `navigator.clipboard` (see {@link stubClipboard}). */
export interface ClipboardStub {
  /** Every `writeText()` text, in order. */
  readonly writes: readonly string[];
  /** The clipboard text (`readText()` answers it; `writeText()` sets it). */
  text: string;
  /** `true` — `writeText()` / `readText()` reject (permission denied). */
  isRejecting: boolean;
  restore(): void;
}

/** Install `navigator.clipboard` with `writeText` / `readText` recording into the returned handle. */
export function stubClipboard(opts: { text?: string; isRejecting?: boolean } = {}): ClipboardStub {
  const writes: string[] = [];
  const handle = {
    writes,
    text: opts.text ?? '',
    isRejecting: opts.isRejecting ?? false,
  } as unknown as ClipboardStub;
  const clipboard = {
    writeText: async (text: string): Promise<void> => {
      if (handle.isRejecting) throw new DOMException('Write permission denied.', 'NotAllowedError');
      writes.push(String(text));
      handle.text = String(text);
    },
    readText: async (): Promise<string> => {
      if (handle.isRejecting) throw new DOMException('Read permission denied.', 'NotAllowedError');
      return handle.text;
    },
  };
  const restoreProperty = snapshotProperty(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clipboard });
  handle.restore = restorable(restoreProperty);
  return handle;
}

// ── ElementInternals ─────────────────────────────────────────────────────────

/** A stand-in `ElementInternals` (see {@link stubElementInternals}). */
export interface ElementInternalsStub {
  /** The associated form (`stubElementInternals(el, { form })`), else `null`. Writable. */
  form: HTMLFormElement | null;
  readonly willValidate: boolean;
  readonly validity: ValidityState;
  readonly validationMessage: string;
  readonly states: Set<string>;
  readonly labels: NodeList | readonly Element[];
  readonly shadowRoot: ShadowRoot | null;
  ariaRequired: string | null;
  setValidity(flags?: ValidityStateFlags, message?: string, anchor?: HTMLElement): void;
  checkValidity(): boolean;
  reportValidity(): boolean;
  setFormValue(value: unknown, state?: unknown): void;
  /** How many times the element called `attachInternals()` (core attaches once). */
  readonly attachCount: number;
  /** The last `setFormValue()` value / state. */
  readonly formValue: unknown;
  readonly formState: unknown;
  /** Every `setValidity()` call's arguments, as passed. */
  readonly validityCalls: readonly (readonly unknown[])[];
  restore(): void;
}

/**
 * Give `el` a browser-like `ElementInternals` (jsdom / happy-dom don't wire form association
 * or constraint validation): `el.attachInternals()` returns the stub — call this BEFORE the
 * element connects (core attaches on connect). `setValidity` stores the flags + message (a
 * message is required while invalid; an anchor outside the element throws `NotFoundError`),
 * `checkValidity()` / `reportValidity()` fire a cancelable `invalid` when invalid, and
 * `setFormValue` is recorded.
 */
export function stubElementInternals(el: HTMLElement, opts: { form?: HTMLFormElement | null } = {}): ElementInternalsStub {
  let flags: ValidityStateFlags = {};
  let message = '';
  let attachCount = 0;
  let formValue: unknown;
  let formState: unknown;
  const validityCalls: (readonly unknown[])[] = [];
  const isValid = (): boolean => !Object.values(flags).some(Boolean);
  const internals: ElementInternalsStub = {
    form: opts.form ?? null,
    willValidate: true,
    get validity() {
      return { ...flags, valid: isValid() } as unknown as ValidityState;
    },
    get validationMessage() {
      return message;
    },
    states: new Set<string>(),
    labels: [],
    get shadowRoot() {
      return el.shadowRoot;
    },
    ariaRequired: null,
    setValidity(...args: [ValidityStateFlags?, string?, HTMLElement?]) {
      validityCalls.push(args);
      const [next = {}, msg, anchor] = args;
      const isInvalid = Object.values(next).some(Boolean);
      if (isInvalid && !msg) throw new TypeError("Failed to execute 'setValidity': the message must be non-empty when a flag is set");
      if (anchor && !el.contains(anchor) && !el.shadowRoot?.contains(anchor)) {
        throw new DOMException("Failed to execute 'setValidity': the anchor isn't a shadow-including descendant", 'NotFoundError');
      }
      flags = { ...next };
      message = isInvalid ? msg! : '';
    },
    checkValidity() {
      if (isValid()) return true;
      el.dispatchEvent(new Event('invalid', { cancelable: true }));
      return false;
    },
    reportValidity() {
      return internals.checkValidity();
    },
    setFormValue(value: unknown, state?: unknown) {
      formValue = value;
      formState = state === undefined ? value : state;
    },
    get attachCount() {
      return attachCount;
    },
    get formValue() {
      return formValue;
    },
    get formState() {
      return formState;
    },
    validityCalls,
    restore: () => {},
  };
  const restoreProperty = snapshotProperty(el, 'attachInternals');
  Object.defineProperty(el, 'attachInternals', {
    configurable: true,
    writable: true,
    value: () => {
      attachCount += 1;
      return internals as unknown as ElementInternals;
    },
  });
  internals.restore = restorable(restoreProperty);
  return internals;
}
