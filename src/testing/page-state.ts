/**
 * `resetPageState()` — put back EVERY page-wide state core keeps (shared by every copy of core
 * on the page), so one test's settings, open overlays or stored levels never leak into the next.
 *
 * The coverage is a table ({@link PAGE_STATE}): each slot names the shared-state keys
 * (`Symbol.for` on `globalThis`), `window.components` settings, per-tag settings and storage
 * prefixes it resets. `page-state.test.ts` scans core's sources and the live
 * `window.components` and FAILS when a new page-wide state isn't in the table (or in
 * {@link NOT_PAGE_STATE} with the reason it needs no reset) — so one can't be forgotten.
 */
import { __resetActions } from '../actions/resolve.js';
import { __resetAdoptedStyles } from '../dom/adopt-styles.js';
import { __resetCustomStyles } from '../dom/custom-styles.js';
import { __resetPageDrag } from '../dom/page-drag.js';
import { __resetIconHook } from '../dom/render-icon.js';
import { __resetLoaderHook } from '../dom/render-loader.js';
import { __resetStateStore } from '../dom/state-store.js';
import { __resetResponsive } from '../element/responsive.js';
import { __resetElementSizeObservers } from '../environment/element-size.js';
import { __resetEnvironment } from '../environment/environment.js';
import { __resetMotion } from '../environment/motion.js';
import { __resetTheme } from '../environment/theme.js';
import { __resetLocale } from '../locale/page-locale.js';
import { __resetLoggingLevels } from '../logging/global-logging.js';
import { __resetLogPersistence } from '../logging/log-core.js';
import { __resetOpenMenus } from '../menu/open-menu.js';
import { __resetBackEntry } from '../overlay/back-entry.js';
import { __resetOverlays, dismissAllOverlays } from '../overlay/active-overlay.js';
import { __resetScrollLock } from '../overlay/scroll-lock.js';

/** One page-wide state and its reset. */
export interface PageStateSlot {
  name: string;
  /** Full `Symbol.for` keys of the `globalThis` state it resets. */
  sharedKeys?: readonly string[];
  /** Non-enumerable `window.components.<key>` settings it resets. */
  pageSettings?: readonly string[];
  /** The `__reset*` test hooks it calls (module-level state). */
  hooks?: readonly string[];
  reset(): void;
}

const core = (name: string): string => `@keenmate/web-components-core:${name}`;

/**
 * Per-tag settings on a `window.components[tag]` entry, cleared through their accessors (their
 * values live in closures on the entry). `logging` = the type's own levels (`resetLogging()`).
 */
export const TAG_SETTINGS: readonly string[] = ['responsive', 'responsiveCallback', 'customStyles', 'getCustomStylesCallback', 'shouldHoistImports', 'logging'];

/** The registry members of a `window.components[tag]` entry — identity, not state. */
export const TAG_REGISTRY_MEMBERS: readonly string[] = ['version', 'config', 'register', 'getInstances'];

/** localStorage prefixes core writes. */
export const STORAGE_PREFIXES: readonly string[] = ['km-state:', 'km-log:'];

/** Reset the per-tag settings of every registered entry; drop entries the page created but nobody registered. */
function resetTagSettings(): void {
  if (typeof window === 'undefined' || !window.components) return;
  const components = window.components as Record<string, unknown>;
  for (const tag of Object.keys(components)) {
    const entry = components[tag] as Record<string, unknown> | undefined;
    if (!entry || typeof entry !== 'object' || typeof entry.register !== 'function') {
      delete components[tag]; // a pre-registration entry a test created
      continue;
    }
    for (const key of TAG_SETTINGS) {
      if (key === 'logging') (entry.logging as { resetLogging?: () => void } | undefined)?.resetLogging?.();
      else if (entry[key] != null) entry[key] = null;
    }
  }
}

/** Every page-wide state core keeps, and how to reset it. Order matters: overlays close before their state is dropped. */
export const PAGE_STATE: readonly PageStateSlot[] = [
  {
    name: 'overlays (open overlays, click routing, open menus)',
    sharedKeys: [core('open-overlays'), core('overlay-pending-click'), core('overlay-routing-v3'), core('open-menus')],
    hooks: ['__resetOverlays', '__resetOpenMenus'],
    reset: () => {
      try {
        dismissAllOverlays(); // close what a test left open (menus, dialogs, popovers) through their own close paths
      } finally {
        __resetOverlays();
        __resetOpenMenus();
      }
    },
  },
  { name: 'phone Back entry', sharedKeys: [core('back-entry')], hooks: ['__resetBackEntry'], reset: __resetBackEntry },
  { name: 'body scroll lock', sharedKeys: ['km-scroll-lock'], hooks: ['__resetScrollLock'], reset: __resetScrollLock },
  { name: 'environment + breakpoints', sharedKeys: [core('breakpoints'), core('os')], pageSettings: ['os', 'breakpoints'], hooks: ['__resetEnvironment'], reset: __resetEnvironment },
  { name: 'element-size observers', hooks: ['__resetElementSizeObservers'], reset: __resetElementSizeObservers },
  { name: 'theme watchers', sharedKeys: ['@keenmate/web-components-core/theme@1'], hooks: ['__resetTheme'], pageSettings: ['theme'], reset: __resetTheme },
  {
    name: 'responsive page rules',
    sharedKeys: [core('responsive'), core('responsive-page-warnings')],
    pageSettings: ['responsive', 'responsiveCallback'],
    hooks: ['__resetResponsive'],
    reset: __resetResponsive,
  },
  {
    name: 'logging (page level, type levels, persisted levels, capture sink)',
    sharedKeys: [core('logging'), core('core-logging'), core('log-persist-prefix'), core('log-sink')],
    pageSettings: ['logging'],
    hooks: ['__resetLoggingLevels', '__resetLogPersistence', '__resetPageLogging'],
    reset: () => {
      __resetLoggingLevels(); // includes __resetPageLogging's page level
      __resetLogPersistence();
    },
  },
  { name: 'adopted-style caches', sharedKeys: [core('adopted-styles@1')], hooks: ['__resetAdoptedStyles'], reset: __resetAdoptedStyles },
  {
    name: 'custom styles (page switch, warnings, hoisted @imports)',
    sharedKeys: [core('custom-styles'), core('custom-styles-imports')],
    pageSettings: ['shouldHoistImports'],
    hooks: ['__resetCustomStyles'],
    reset: __resetCustomStyles,
  },
  { name: 'page loader hook', sharedKeys: [core('loader')], pageSettings: ['renderLoadingCallback'], hooks: ['__resetLoaderHook'], reset: __resetLoaderHook },
  { name: 'page icon hook + map', sharedKeys: [core('icon')], pageSettings: ['renderIconCallback', 'icons'], hooks: ['__resetIconHook'], reset: __resetIconHook },
  { name: 'page motion', sharedKeys: [core('motion')], pageSettings: ['motion'], hooks: ['__resetMotion'], reset: __resetMotion },
  { name: 'page locale + security', sharedKeys: [core('locale')], pageSettings: ['locale', 'security'], hooks: ['__resetLocale'], reset: __resetLocale },
  { name: 'persisted UI state (km-state:*)', hooks: ['__resetStateStore'], reset: __resetStateStore },
  { name: 'page drag watch', hooks: ['__resetPageDrag'], reset: __resetPageDrag },
  { name: 'running actions', hooks: ['__resetActions'], reset: __resetActions },
  { name: 'per-tag settings (window.components[tag])', reset: resetTagSettings },
];

/** Shared-state keys that are NOT test state, with the reason (the guard test accepts these). */
export const NOT_PAGE_STATE: Readonly<Record<string, string>> = {
  [core('instances')]: 'derived: the live connected elements (removed / destroyed by cleanup())',
  [core('connection-watchers')]: 'derived: per-element WeakMap, gone with the element',
  [core('removal-watchers')]: 'derived: per-element WeakMap, gone with the element',
  [core('logger-bundles')]: 'definitions: the bundles components registered (like customElements) — their levels are reset',
  [core('test-tag-seq')]: 'uniqueTag() must never hand out a tag twice',
};

/**
 * Reset the page-wide state core keeps across components (shared by every copy of core): open
 * overlays / menus / the phone Back entry, the body scroll lock, the environment snapshot and
 * breakpoints, element-size observers, theme watchers, the responsive page rules, every logging
 * level (page, component type, persisted `km-log:*`), adopted-style caches, the custom-styles page
 * switch + hoisted `@import`s, the page `renderLoadingCallback` / `renderIconCallback` / `icons` /
 * `motion` / `locale` / `security` / `os` / `breakpoints` / `theme`, persisted UI state (`km-state:*`), the page drag watch, running
 * actions, and every `window.components[tag]` setting (`responsive*`, `customStyles`,
 * `getCustomStylesCallback`, `shouldHoistImports`, the type's logging levels). Silent — nobody
 * is notified (call it after `cleanup()`, when the elements are gone). Every slot runs even if one
 * throws; the errors are rethrown at the end.
 */
export function resetPageState(): void {
  const errors: unknown[] = [];
  for (const slot of PAGE_STATE) {
    try {
      slot.reset();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, `resetPageState(): ${errors.length} resets threw`);
}
