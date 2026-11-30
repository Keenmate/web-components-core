import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BlissElement } from '../element/bliss-element.js';
import { registerComponent } from '../global/register-component.js';
import { createLoggers } from '../logging/create-loggers.js';
import { getLogPersistKeyPrefix, setLogPersistKeyPrefix } from '../logging/log-core.js';
import { getPageMotion } from '../environment/motion.js';
import { lockBodyScroll } from '../overlay/scroll-lock.js';
import { registerOverlay } from '../overlay/active-overlay.js';
import { cleanup, onCleanup, resetPageState, uniqueTag } from './index.js';
import { NOT_PAGE_STATE, PAGE_STATE, STORAGE_PREFIXES, TAG_REGISTRY_MEMBERS, TAG_SETTINGS } from './page-state.js';

afterEach(() => {
  cleanup();
  resetPageState();
});

/** Core's `src/` (vitest runs from the package root). */
const SRC = join(process.cwd(), 'src');

/** Every non-test source file of core. */
function sources(dir = SRC): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.ts$/.test(name) && !/\.test\.ts$|\.test-util\.ts$|\.d\.ts$/.test(name)) out.push({ path, text: readFileSync(path, 'utf8') });
  }
  return out;
}

const covered = (pick: (slot: (typeof PAGE_STATE)[number]) => readonly string[] | undefined): Set<string> =>
  new Set(PAGE_STATE.flatMap((slot) => pick(slot) ?? []));

class Plain extends BlissElement {}

describe('resetPageState — the guard (a new page-wide state must be registered)', () => {
  it('every globalThis shared-state key core creates is reset (or listed as not page state)', () => {
    const keys = new Set<string>();
    const unresolved: string[] = [];
    for (const { path, text } of sources()) {
      if (!/\bsharedState\s*(<[^>]*>)?\(/.test(text) || path.endsWith('shared-state.ts')) continue;
      for (const m of text.matchAll(/sharedStateKey\('([^']+)'\)/g)) keys.add(`@keenmate/web-components-core:${m[1]}`);
      // `const STATE_KEY = '…'` (a literal key) passed to sharedState(STATE_KEY, …)
      for (const call of text.matchAll(/\bsharedState\s*(?:<[^>]*>)?\(\s*([A-Za-z_]\w*)\s*,/g)) {
        const id = call[1]!;
        const def = new RegExp(`const ${id}\\s*=\\s*(?:'([^']+)'|sharedStateKey\\('([^']+)'\\))`).exec(text);
        if (!def) unresolved.push(`${path}: ${id}`);
        else keys.add(def[1] ?? `@keenmate/web-components-core:${def[2]}`);
      }
    }
    expect(unresolved).toEqual([]);
    const known = covered((s) => s.sharedKeys);
    const missing = [...keys].filter((k) => !known.has(k) && !(k in NOT_PAGE_STATE));
    expect(missing).toEqual([]);
    expect(keys.size).toBeGreaterThan(20); // the scan really found them
  });

  it('every __reset* test hook in core is called by a slot', () => {
    const hooks = new Set<string>();
    for (const { path, text } of sources()) {
      if (path.includes(`${join('src', 'testing')}`)) continue;
      for (const m of text.matchAll(/export function (__reset\w+)/g)) hooks.add(m[1]!);
    }
    const known = covered((s) => s.hooks);
    expect([...hooks].filter((h) => !known.has(h))).toEqual([]);
  });

  it('every window.components page setting and per-tag setting core installs is reset', () => {
    registerComponent(uniqueTag('guard'), class extends Plain {} as unknown as CustomElementConstructor, {
      config: { name: 'x', version: '1' },
      logging: createLoggers('GUARD'),
    });
    const components = window.components as Record<string, unknown>;
    const pageKeys = Object.getOwnPropertyNames(components).filter((k) => !k.includes('-'));
    const known = covered((s) => s.pageSettings);
    expect(pageKeys.filter((k) => !known.has(k))).toEqual([]);
    for (const tag of Object.keys(components)) {
      const keys = Object.keys(components[tag] as object);
      expect(keys.filter((k) => !TAG_SETTINGS.includes(k) && !TAG_REGISTRY_MEMBERS.includes(k))).toEqual([]);
    }
  });

  it('only the known modules write localStorage (their prefixes are reset)', () => {
    const writers = sources()
      .filter(({ text }) => /localStorage/.test(text) && /setItem\(/.test(text))
      .map(({ path }) => path.slice(SRC.length + 1).replace(/\\/g, '/'));
    expect(writers.sort()).toEqual(['dom/state-store.ts', 'logging/log-core.ts']);
    expect(STORAGE_PREFIXES).toEqual(['km-state:', 'km-log:']);
  });
});

describe('resetPageState — what it resets', () => {
  it('page settings on window.components go back to unset', async () => {
    registerComponent(uniqueTag('rs'), class extends Plain {} as unknown as CustomElementConstructor, { config: { name: 'x', version: '1' } });
    const c = window.components!;
    c.renderLoadingCallback = () => {};
    c.renderIconCallback = () => null;
    c.icons = { a: 'b' };
    c.motion = 'none';
    c.locale = { locale: 'de' };
    c.security = { shouldEscapeLabels: true };
    c.shouldHoistImports = false;
    c.responsive = { device: { mobile: {} } };
    c.responsiveCallback = () => null;
    c.logging!.enableLogging('debug');
    expect(document.documentElement.getAttribute('data-motion')).toBe('none');
    resetPageState();
    expect(c.renderLoadingCallback).toBeUndefined();
    expect(c.renderIconCallback).toBeUndefined();
    expect(c.icons).toBeUndefined();
    expect(getPageMotion()).toBe('auto');
    expect(document.documentElement.hasAttribute('data-motion')).toBe(false);
    expect(c.locale).toBeUndefined();
    expect(c.security).toBeUndefined();
    expect(c.shouldHoistImports).toBeUndefined();
    expect(c.responsive).toBeFalsy();
    expect(c.responsiveCallback).toBeFalsy();
  });

  it('per-tag settings are cleared; an unregistered pre-entry is dropped; the registration stays', () => {
    const tag = uniqueTag('tagset');
    const logging = createLoggers('TAGSET');
    registerComponent(tag, class extends Plain {} as unknown as CustomElementConstructor, { config: { name: 'x', version: '1' }, logging });
    const entry = window.components![tag]!;
    entry.customStyles = '.x{}';
    entry.getCustomStylesCallback = () => '';
    entry.shouldHoistImports = false;
    entry.responsive = { device: { mobile: {} } };
    entry.logging!.enableLogging('debug');
    (window.components as Record<string, unknown>)['pre-entry'] = { customStyles: '.y{}' };
    resetPageState();
    expect(window.components![tag]).toBe(entry);
    expect(entry.customStyles).toBeUndefined();
    expect(entry.getCustomStylesCallback).toBeUndefined();
    expect(entry.shouldHoistImports).toBeUndefined();
    expect(entry.responsive).toBeFalsy();
    expect(logging.loggers.INIT.getLevel()).toBe(3); // warn
    expect('pre-entry' in window.components!).toBe(false);
  });

  it('storage: km-state:* and km-log:* entries go; other keys stay; the persist prefix is restored', () => {
    localStorage.setItem('km-state:web-x:k', '{}');
    localStorage.setItem('km-log:NS:CAT', 'DEBUG');
    localStorage.setItem('app-key', '1');
    setLogPersistKeyPrefix('my-log');
    localStorage.setItem('my-log:NS:CAT', 'DEBUG');
    resetPageState();
    expect(Object.keys(localStorage)).toEqual(['app-key']);
    expect(getLogPersistKeyPrefix()).toBe('km-log');
    localStorage.clear();
  });

  it('open overlays are dismissed through their own close path; the scroll lock is released', () => {
    const scrollTo = window.scrollTo;
    window.scrollTo = (() => {}) as typeof window.scrollTo; // jsdom has no scrolling
    onCleanup(() => void (window.scrollTo = scrollTo));
    let closed = 0;
    registerOverlay(() => closed++);
    lockBodyScroll();
    resetPageState();
    expect(closed).toBe(1);
    expect(document.body.style.position).toBe('');
  });
});
