/**
 * `registerComponent` — the one place a Keenmate component publishes itself to
 * the `window.components` global (SPEC §12.3). It replaces the block every
 * shipping component copy-pasted (and drifted): it defines the custom element,
 * exposes build metadata + logging controls, and wires `getInstances()` to the
 * live-instance registry `BlissElement` maintains automatically.
 *
 * ```ts
 * registerComponent('web-multiselect', WebMultiSelectElement, {
 *   config: { name: __PACKAGE_NAME__, version: __VERSION__, author: __AUTHOR__ },
 *   logging,               // the LoggerBundle from createLoggers()
 * });
 * // -> window.components['web-multiselect'] = { version, config, logging, register, getInstances }
 * ```
 */
import { define } from '../element/define.js';
import { coreLog } from '../logging/element-logger.js';
import type { LoggerBundle, LogLevelDesc } from '../logging/create-loggers.js';
import { attachLoggerBundle } from '../logging/logger-registry.js';
import { publishPageLogging, type PageLoggingControls } from '../logging/global-logging.js';
import { publishLoaderHook, type RenderLoadingCallback } from '../dom/render-loader.js';
import { publishIconHook, type RenderIconCallback } from '../dom/render-icon.js';
import { publishMotionHook, type Motion } from '../environment/motion.js';
import { publishEnvironmentSettings, type BreakpointMap, type PageOS } from '../environment/environment.js';
import { publishThemeSetting, type ThemeMode } from '../environment/theme.js';
import { publishLocaleHooks, type PageLocale, type PageSecurity } from '../locale/page-locale.js';
import { getInstances } from './instances.js';
import {
  installTagResponsiveHooks,
  publishResponsiveHooks,
  type ResponsiveCallback,
  type ResponsiveMap,
} from '../element/responsive.js';
import { installTagStyleHooks } from '../dom/custom-styles.js';
import type { CustomStylesCallback } from '../dom/custom-styles.js';

/** Build/package metadata surfaced for runtime introspection. Extra keys are allowed. */
export interface ComponentConfig {
  name: string;
  version: string;
  author?: string;
  license?: string;
  repository?: string;
  homepage?: string;
  /** The core package this component was built against, when it wants to surface it. */
  core?: { name: string; version: string };
  [key: string]: unknown;
}

/** The logging controls exposed on the global — a flattened view of a {@link LoggerBundle}. */
/**
 * `window.components[tag].logging`: this component type's own level. It wins over the
 * page-wide level and loses to an element's own (`el.enableLogging()`); nothing is set
 * by default.
 */
export interface ComponentLoggingControls {
  /** Set the type's level on every category (default: `debug`). */
  enableLogging(level?: LogLevelDesc): void;
  /** Set the type's level to `silent`. */
  disableLogging(): void;
  setLogLevel(level: LogLevelDesc): void;
  /** Clear the type's own levels: it follows the page-wide level again. */
  resetLogging(): void;
  /** Bare (`'DATA'`) or namespaced as it prints (`'GRID:DATA'`); `null` clears that category's level. */
  setCategoryLevel(category: string, level: LogLevelDesc | null): void;
  getCategories(): string[];
}

/** One `window.components[tag]` entry. */
export interface RegisteredComponent<T extends HTMLElement = HTMLElement> {
  /** The component's build version (shortcut for `config.version`). */
  version(): string;
  config: ComponentConfig;
  logging?: ComponentLoggingControls;
  /** Idempotently define the custom element. Called for you unless `shouldAutoDefine: false`. */
  register(): void;
  /** The live, connected instances of this tag — the per-instance handles. */
  getInstances(): T[];
  /**
   * Per-tag responsive map (SPEC §6.7): partial configs by `device` class and/or `breakpoint`,
   * applied to every instance of this tag (beats the page-wide rules, loses to
   * anything set on the instance). Assigning re-evaluates the live instances.
   */
  responsive?: ResponsiveMap;
  /** Per-tag responsive callback (SPEC §6.7) — runs after the per-tag map. */
  responsiveCallback?: ResponsiveCallback;
  /**
   * CSS for every instance of this tag (SPEC §12.8), in its own `<style>` before the
   * instance's own custom CSS — so `@import url(…)` works and an instance can override it.
   * Assigning updates the live instances. `getCustomStylesCallback` wins when both are set.
   */
  customStyles?: string;
  /** Per-tag CSS computed per instance from the component's context (SPEC §12.8); beats `customStyles`. */
  getCustomStylesCallback?: CustomStylesCallback;
  /** Link custom-CSS `@import`s in the page head for this tag (SPEC §12.8); beats the page-wide switch. */
  shouldHoistImports?: boolean;
}

export interface RegisterComponentOptions {
  config: ComponentConfig;
  /** The `createLoggers()` bundle; its controls are exposed under `logging`. */
  logging?: LoggerBundle<string>;
  /** Define the element on registration (default `true`); `register()` stays available regardless. */
  shouldAutoDefine?: boolean;
}

/**
 * `window.components`: one entry per component tag, plus the NON-enumerable
 * page-wide `logging` switch (every bundle — components + CORE) and the
 * NON-enumerable page-wide `renderLoadingCallback` (SPEC §12.14) / `renderIconCallback` + `icons` (§12.33) hooks and
 * `responsive` / `responsiveCallback` rules (SPEC §6.7). Tag names
 * always contain a hyphen, so neither can clash, and enumerating the object
 * still yields tags only.
 */
export type ComponentsRegistry = Record<string, RegisteredComponent | undefined> & {
  readonly logging?: PageLoggingControls;
  /** Page-wide responsive map (SPEC §6.7) — the lowest rule layer, for every component. Non-enumerable. */
  responsive?: ResponsiveMap;
  /** Page-wide responsive callback (SPEC §6.7) — runs after the page-wide map. Non-enumerable. */
  responsiveCallback?: ResponsiveCallback;
  /** Page-wide loader look: draws every component's loading states unless an instance `renderLoadingCallback` is set. */
  renderLoadingCallback?: RenderLoadingCallback;
  /**
   * Page-wide icon hook (SPEC §12.33): maps an icon name that isn't a built-in to markup for every component;
   * `null` = not mine (icon-font classes / text follow). Non-enumerable.
   */
  renderIconCallback?: RenderIconCallback;
  /**
   * Page-wide icon map (SPEC §12.33): ONE flat dictionary, `'<tag>.<name>'` checked before `'<name>'`; a value is an
   * icon string (markup, a built-in name, class names). Asked after the hooks, before the component's defaults.
   * Assigning replaces it. Non-enumerable.
   */
  icons?: Readonly<Record<string, string>>;
  /**
   * Page-wide OS family (SPEC §12.9) instead of detection: how `Mod` shortcuts resolve and how shortcuts are
   * labelled (`⌘K` vs `Ctrl+K`). `'auto'` (default) / `null` = detect. Non-enumerable.
   */
  os?: PageOS | null;
  /**
   * Page-wide width buckets of `env.breakpoint` (SPEC §12.9): names → inclusive max widths in px (`Infinity` for the
   * largest). Wins over the `--base-breakpoint-*` tokens; `null` (default) = the tokens / the defaults. Non-enumerable.
   */
  breakpoints?: BreakpointMap | null;
  /**
   * Page-wide color scheme (SPEC §12.10): `'dark'` / `'light'` force every component (observers pause), `'auto'`
   * (default) / `null` = detect from the page / `theme-source`. Non-enumerable.
   */
  theme?: ThemeMode | null;
  /** Page-wide motion level (SPEC §12.16) for every component whose own `motion` is `auto`. Non-enumerable. */
  motion?: Motion;
  /** Page-wide locale, settings, the flat `labels` dictionary and `translateCallback` (SPEC §12.24). Non-enumerable; assigning replaces it. */
  locale?: PageLocale;
  /** Page-wide security switches (`shouldEscapeLabels`, SPEC §12.24). Non-enumerable. */
  security?: PageSecurity;
  /**
   * Page-wide (SPEC §12.8): link custom-CSS `@import`s in the page head so their `@font-face`
   * registers (default on). `false` when the page loads those fonts itself. Non-enumerable.
   */
  shouldHoistImports?: boolean;
};

declare global {
  interface Window {
    /** Registry of Keenmate web components, keyed by tag name (+ the non-enumerable `logging` switch). */
    components?: ComponentsRegistry;
  }
}

/** The existing `window.components[tagName]` entry when the tag is defined by a different class. */
function registeredByAnotherClass(tagName: string, elementClass: CustomElementConstructor): RegisteredComponent | undefined {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') return undefined;
  const defined = customElements.get(tagName);
  if (!defined || defined === elementClass) return undefined;
  const existing = window.components?.[tagName];
  return existing && typeof existing.register === 'function' ? existing : undefined;
}

function safeVersion(entry: RegisteredComponent): string {
  try {
    return entry.version();
  } catch {
    return 'unknown';
  }
}

function flattenLogging(bundle: LoggerBundle<string>): ComponentLoggingControls {
  return {
    enableLogging: (level) => bundle.enableLogging(level),
    disableLogging: () => bundle.disableLogging(),
    setLogLevel: (level) => bundle.setLogLevel(level),
    resetLogging: () => bundle.resetLogging(),
    setCategoryLevel: (category, level) => bundle.setCategoryLevel(category, level),
    getCategories: () => [...bundle.LOGGING_CATEGORIES],
  };
}

/**
 * Publish `elementClass` under `tagName` on `window.components` and (by default)
 * define the custom element. Returns the registry entry. SSR-safe: the global
 * write is skipped when `window` is absent, and `define()` no-ops without
 * `customElements`.
 */
export function registerComponent<T extends HTMLElement = HTMLElement>(
  tagName: string,
  elementClass: CustomElementConstructor,
  options: RegisterComponentOptions,
): RegisteredComponent<T> {
  const { config, logging, shouldAutoDefine = true } = options;
  // The tag is already defined by ANOTHER class with a full registry entry: the page loads
  // the component twice (two bundles, or two versions). The browser keeps the first
  // definition, so the entry must keep describing it — replacing it would report this
  // copy's version and lose the live instances / logging of the elements actually on the page.
  const taken = registeredByAnotherClass(tagName, elementClass);
  if (taken) {
    coreLog(null, 'INIT', 'ELEMENT').warn(
      `<${tagName}> is already registered (version ${safeVersion(taken)}); a second copy (version ${config.version}) was ignored — the page loads this component twice`,
    );
    return taken as RegisteredComponent<T>;
  }
  // Make the bundle discoverable by tag so BlissElement can build per-instance
  // loggers (this.log) for elements of this tag (SPEC §12.3).
  if (logging) attachLoggerBundle(tagName, logging);
  const fields: RegisteredComponent<T> = {
    version: () => config.version,
    config,
    ...(logging ? { logging: flattenLogging(logging) } : {}),
    register: () => define(tagName, elementClass),
    getInstances: () => getInstances<T>(tagName),
  };
  let entry = fields;
  if (typeof window !== 'undefined') {
    const components = (window.components ??= {});
    // ADOPT an entry the page created before this script ran (e.g. to set its
    // per-tag `responsive` rules early): keep the object, add the registry members.
    const existing = components[tagName] as unknown;
    if (existing && typeof existing === 'object') {
      if (!logging) delete (existing as { logging?: unknown }).logging;
      entry = Object.assign(existing, fields) as RegisteredComponent<T>;
    }
    installTagResponsiveHooks(entry, tagName); // adopts a pre-set responsive / responsiveCallback
    installTagStyleHooks(entry, tagName); // adopts a pre-set customStyles / getCustomStylesCallback
    components[tagName] = entry as RegisteredComponent;
    publishPageLogging(); // re-publish if the page replaced window.components
    publishLoaderHook();
    publishIconHook();
    publishMotionHook();
    publishEnvironmentSettings();
    publishThemeSetting();
    publishLocaleHooks();
    publishResponsiveHooks();
  } else {
    installTagResponsiveHooks(entry, tagName);
    installTagStyleHooks(entry, tagName);
  }
  if (shouldAutoDefine) define(tagName, elementClass);
  return entry;
}
