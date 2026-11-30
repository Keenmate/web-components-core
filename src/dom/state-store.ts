/**
 * Persisted UI state (SPEC §12.17): what the user arranged — a popover's size, column widths /
 * order — kept across page loads. ONE way for every component (rulebook C-CA-17): the input rows
 * `storageKey` (`storage-key`, unset = off), `loadStateCallback`, `saveStateCallback`, and one
 * handle from {@link createStateStore}. Default store: `localStorage['km-state:<tag>:<key>']`; with
 * the callbacks the host keeps it instead (per user, on the server). The component documents its
 * own state shape.
 */
import { coreLog } from '../logging/element-logger.js';
import type { ComponentContext } from '../element/context.js';

/**
 * `loadStateCallback(ctx)` — the saved state for `ctx.key`, or `null` / `undefined`. May be async.
 * `ctx` carries the component context (`controller`, `element`) when the component wraps it (`toContext`).
 */
export type LoadStateCallback<S, C extends object = Partial<ComponentContext>> = (ctx: { key: string } & C) => S | null | undefined | Promise<S | null | undefined>;
/** `saveStateCallback(ctx)` — store `ctx.state` (the whole state) for `ctx.key`. May be async. */
export type SaveStateCallback<S, C extends object = Partial<ComponentContext>> = (ctx: { key: string; state: S } & C) => void | Promise<void>;

/** The persistence inputs of a component (rulebook C-CA-17 row names) — in a BlissElement, `this.config`. */
export interface StateStoreConfig<S> {
  /** Empty / `null` / unset = persistence off. */
  storageKey?: string | null;
  /** `null` / unset (and no `saveStateCallback`) → localStorage. */
  loadStateCallback?: LoadStateCallback<S> | null;
  /** `null` / unset (and no `loadStateCallback`) → localStorage. */
  saveStateCallback?: SaveStateCallback<S> | null;
}

export interface StateStoreOptions<S> {
  /**
   * The current persistence inputs, read on every call (a new key / callback takes effect at once) —
   * in a BlissElement `() => this.config`.
   */
  getConfig(): StateStoreConfig<S>;
  /**
   * Wrap the callback data (`{ key }` / `{ key, state }`) in the component's callback context —
   * in a BlissElement `(data) => this.withContext(data)`.
   * Default: the data as is.
   */
  toContext?(data: { key: string; state?: S }): object;
}

export interface StateStore<S> {
  /** The saved state for the current key (`null`: none, off, or unreadable). Cached per key. */
  load(): Promise<S | null>;
  /** Merge `partial` into the state and save the whole of it. No-op when off. */
  save(partial: Partial<S>): Promise<void>;
  /** Forget the saved state for the current key (localStorage entry removed; the callback gets `{}`). */
  clear(): Promise<void>;
}

/** The localStorage entry: `km-state:<tag>:<key>`. */
export function getStateStorageKey(tag: string, key: string): string {
  return `km-state:${tag}:${key}`;
}

/**
 * The persisted-state handle of one component instance. Never throws: a failing callback or an
 * unavailable / full / corrupt localStorage is logged and the component keeps working from memory.
 */
export function createStateStore<S extends object>(host: HTMLElement, opts: StateStoreOptions<S>): StateStore<S> {
  const tag = host.localName;
  const log = () => coreLog(host, 'DATA', 'ELEMENT');
  /**
   * The last loaded / saved state, per key AND store (the host's callbacks, or localStorage): a page
   * that sets `loadStateCallback` after the first load, or removes it again, reads from the new store.
   */
  let cache: { key: string; source: 'host' | 'local'; state: S | null } | null = null;
  const sourceOf = (): 'host' | 'local' => {
    const config = opts.getConfig();
    return config.loadStateCallback || config.saveStateCallback ? 'host' : 'local';
  };
  const cached = (key: string): boolean => cache?.key === key && cache.source === sourceOf();
  const currentKey = (): string | null => {
    const key = opts.getConfig().storageKey;
    return typeof key === 'string' && key.length > 0 ? key : null;
  };
  const ctx = (data: { key: string; state?: S }) => (opts.toContext ? opts.toContext(data) : data);
  /**
   * Either callback set → the HOST keeps the state: localStorage is never used, also not for the
   * missing half (a save-only host would otherwise write to the server and read an empty localStorage
   * forever). The missing half is a no-op (`load` → null), warned once.
   */
  let hasWarnedHalf = false;
  const hostCallbacks = () => {
    const config = opts.getConfig();
    const load = config.loadStateCallback ?? null;
    const save = config.saveStateCallback ?? null;
    if ((load || save) && !(load && save) && !hasWarnedHalf) {
      hasWarnedHalf = true;
      log().warn(`${load ? 'loadStateCallback' : 'saveStateCallback'} is set without ${load ? 'saveStateCallback' : 'loadStateCallback'}: the host keeps the state, so set both (localStorage is not used)`);
    }
    return load || save ? { load, save } : null;
  };

  async function read(key: string): Promise<S | null> {
    const host = hostCallbacks();
    if (host) {
      const load = host.load;
      if (!load) return null;
      try {
        return ((await load(ctx({ key }) as { key: string })) ?? null) as S | null;
      } catch (err) {
        log().warn('loadStateCallback threw; starting without saved state', err);
        return null;
      }
    }
    try {
      const raw = globalThis.localStorage?.getItem(getStateStorageKey(tag, key));
      return raw ? (JSON.parse(raw) as S) : null;
    } catch {
      return null; // no localStorage (private mode, SSR) or a corrupt entry: start fresh
    }
  }

  async function write(key: string, state: S): Promise<void> {
    const host = hostCallbacks();
    if (host) {
      const save = host.save;
      if (!save) return;
      try {
        await save(ctx({ key, state }) as { key: string; state: S });
      } catch (err) {
        log().warn('saveStateCallback threw; the state stays in memory', err);
      }
      return;
    }
    try {
      globalThis.localStorage?.setItem(getStateStorageKey(tag, key), JSON.stringify(state));
    } catch {
      // quota / private mode: keep working from memory
    }
  }

  return {
    async load() {
      const key = currentKey();
      if (!key) return null;
      if (cached(key)) return cache!.state;
      const state = await read(key);
      cache = { key, source: sourceOf(), state };
      return state;
    },
    async save(partial) {
      const key = currentKey();
      if (!key) return;
      const current = cached(key) ? cache!.state : await read(key);
      const next = { ...(current ?? {}), ...partial } as S;
      cache = { key, source: sourceOf(), state: next };
      await write(key, next);
    },
    async clear() {
      const key = currentKey();
      if (!key) return;
      cache = { key, source: sourceOf(), state: null };
      if (hostCallbacks()) return write(key, {} as S);
      try {
        globalThis.localStorage?.removeItem(getStateStorageKey(tag, key));
      } catch {
        // nothing to remove
      }
    },
  };
}

/** @internal Test hook (`resetPageState`): remove every `km-state:*` entry from localStorage. */
export function __resetStateStore(): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    for (const key of Object.keys(storage)) if (key.startsWith('km-state:')) storage.removeItem(key);
  } catch {
    // no localStorage (SSR, private mode)
  }
}
