# @keenmate/web-components-core

The shared foundation of the Keenmate web components: a reactive input model, the `BlissElement`
base class and the page-wide helpers every component builds on.

## What is it

A **library, not a component**. It defines no element of its own; it consolidates the
custom-element plumbing that the shipping components (`web-multiselect`, `web-daterangepicker`,
`web-treeview`, `web-dropzone`, `web-grid`, …) each used to re-implement — one input table with
converters for attributes, properties and callbacks, the `BlissElement` lifecycle, typed events,
categorized logging and the `window.components` global — into one package, so correctness lives
in a single place and can't drift.

Around that core sit the helpers several components need on the same page: device / viewport
classification and presentation (floating panel vs fullscreen sheet), page-wide responsive rules,
theme context, motion level, a shared scroll lock and overlay tree, container scroll, and the
`/positioning`, `/menu`, `/search`, `/actions`, `/testing` and `/cem` subpaths.

> **[`docs/SPEC.md`](docs/SPEC.md) is the source of truth** for design intent. This README is
> the landing page; read the relevant SPEC section before changing behavior.

## What's New in v1.0.0-rc29

Upgrade guide: the [1.0.0-rc29 release notes](release-notes/1.0.0-rc29.md); full list: the [CHANGELOG 1.0.0-rc29 section](CHANGELOG.md).

A focused accessibility release: a `<label>` now works on every form-associated component. Nothing is renamed; components pick it up when they update to rc29 and drop their own label code.

- **Labels — a `<label for>` reaches the control inside the component** — A labelled web-multiselect or web-daterangepicker used to be announced by its placeholder ("Search…", "YYYY-MM-DD"), and clicking the label did nothing (WCAG 1.3.1 / 4.1.2 / 2.5.3). Core now handles it once for every form-associated `BlissElement`. A click on the host from a `<label for>` or a wrapping `<label>` focuses the `getValidityAnchor()` control; a button, `role="button"` or file-input anchor is also clicked, like a native label. That control gets the host's name as an `aria-label`, computed like a native control's: `aria-labelledby`, then `aria-label`, then the labels' text. It is re-read after every flush, on connect, on focus and on the value-change paths. Remove the label and the component's own name comes back. It works with or without a `<form>` around the field.
- **Anchors that a label can't focus** — If the validity anchor is a `<div>` (web-dropzone's drop card), focus and name go to the first focusable control inside it, and the file input opens the picker. The control's own `aria-labelledby` is set aside while the host is labelled and restored afterwards. A validity flag whose anchor was re-rendered away no longer logs "anchor rejected"; the current `getValidityAnchor()` takes its place.
- **`labelChanged(label)` and `getHostLabel()` — for components that name their control themselves** — web-editor writes its name through ProseMirror's attributes. A component like that overrides the opt-in `labelChanged(label)` hook; core then never writes the `aria-label` and reports every change instead (`null` when the label goes away). `getHostLabel()` reads the current text at any time. Element reflection (`ariaLabelledByElements`) isn't used because Firefox crashes the page when it is read back.

## What's New in v1.0.0-rc28

Upgrade guide: the [1.0.0-rc28 release notes](release-notes/1.0.0-rc28.md); full list: the [CHANGELOG 1.0.0-rc28 section](CHANGELOG.md).

The release that finishes the final audit: option names follow one rule, focus rings are readable with any primary colour, and `/testing` is rebuilt so every component's unit suite uses it. Apps see the changes once their components update to rc28; component authors follow the rename tables in the release notes.

- **Option names — `on*` is an event, `*Callback` is a job** — The rulebook's D-NC-26 was revised: an `on*` option is dispatched and its return value ignored; a `*Callback` returns something the caller uses, or does a job the component relies on. About twenty option fields are renamed with no aliases: `openMenu`'s and `createPopover`'s `closeCallback` → `onClose`, `createPointerDrag`'s `moveCallback` / `dropCallback` / `cancelCallback` → `onDragMove` / `onDrop` / `onDragCancel`, `createAsyncRunner`'s `loadingChangeCallback` / `errorCallback` → `onLoadingChange` / `onError`, and `anchor()`'s `placedCallback` / `driftCallback` → `onPlaced` / `onPositionDrift`. The `/a11y`, `createSelection`, `observePageDrag` and `createCustomStyles` hooks follow. `animateOut`'s `doneCallback` becomes `afterExitCallback`, because the caller removes the element in it.
- **Flags — `is*Pressed` and options objects, no bare booleans** — `KeyChord` from `parseKeyChord` / `parseShortcut` now carries `isCtrlPressed` / `isShiftPressed` / `isAltPressed` / `isMetaPressed` instead of `ctrl` / `shift` / `alt` / `meta`. `isPrintableKey(event, isSearching)` becomes `isPrintableKey(event, { isSearching })`, and a logger's `setLevel(level, persist)` becomes `setLevel(level, { shouldPersist })`. That's rulebook D-NC-30: no positional boolean whose meaning you have to look up.
- **Focus — rings readable with any primary** — The `/dialog` buttons and input and the phone sheet's ✕ now draw keyboard focus with `@keenmate/base-css-variables` 2.3.0's `--base-focused-outline-color`: the primary moved just far enough for 3:1 on every surface, 2px wide. A navy primary in dark mode no longer gives a 1.4:1 ring. The dialog input takes the contract's field focus, a focus-coloured border with a ring outside it. Without the contract, the fallbacks use the same formulas.
- **Loader and sheet — they follow the component** — `renderLoader()` now requires the component's `labels`, `isReadonly` and `isDisabled`, so a `renderLoadingCallback` reads `ctx.labels.text(key)` and the state like every other render callback. `createSheetHeader({ host })` draws the sheet's ✕ as the icon `close` through `renderIcon`, so the component's `icons` map, `window.components.icons` and the icon hooks replace it. With none of them set, it's the same ✕ as before.
- **`/testing` — one unit-test kit for every suite** — Nobody used the old `/testing`, so it was rebuilt from what the suites hand-wrote. `await mount(tag, { attrs, props })` waits for the first build, and `cleanup()` removes everything a test added, destroys elements and restores every stub. `resetPageState()` resets all page-wide core state; a guard test fails when a new piece isn't registered. `captureConsole()` sees the component loggers. There are new waits (`nextTask`, `wait`, `afterRemovalCheck`) and stubs for `matchMedia`, the viewport, ResizeObserver, animation frames, the clipboard and `ElementInternals`. Core's tests and six component suites run on it, and the rulebook's C-TE-16 catches a hand-written copy.
- **Fixes — found by running three browsers** — The suites now run on Chromium, Firefox and WebKit, which found real bugs. `observeTextInput` dropped Firefox's duplicate `input` after a composition only when the callback had left the field unchanged, so commandpalette searched twice when its callback rewrote the field. A listener that resized its own element raised "ResizeObserver loop completed". A drag cancelled with Escape let its release click through. And `toCssLength({ allowNegative: true })` rejected `-4px`.

Earlier releases: [1.0.0-rc27](release-notes/1.0.0-rc27.md), [1.0.0-rc26](release-notes/1.0.0-rc26.md), [1.0.0-rc25](release-notes/1.0.0-rc25.md), [1.0.0-rc24](release-notes/1.0.0-rc24.md), [1.0.0-rc22](release-notes/1.0.0-rc22.md), [1.0.0-rc21](release-notes/1.0.0-rc21.md), [1.0.0-rc20](release-notes/1.0.0-rc20.md), [1.0.0-rc19](release-notes/1.0.0-rc19.md), [1.0.0-rc18](release-notes/1.0.0-rc18.md), [1.0.0-rc17](release-notes/1.0.0-rc17.md), [1.0.0-rc16](release-notes/1.0.0-rc16.md), [1.0.0-rc15](release-notes/1.0.0-rc15.md), [1.0.0-rc14](release-notes/1.0.0-rc14.md), [CHANGELOG](CHANGELOG.md).

## Demos & docs

- **Demo site** — `npm run dev` (http://localhost:15000): one page per area, every chapter live on small demo elements. The pages are listed in [docs/examples.md](docs/examples.md).
- [Usage / API reference](docs/usage.md) — inputs and converters, `BlissElement`, environment, responsive rules, motion, registration, logging, every subpath, the API index.
- [Theming](docs/theming.md) — the theme context and the menu's `--km-menu-*` / `--base-*` contract.
- [Examples](docs/examples.md) — worked patterns beyond the quick start.
- [Accessibility](docs/accessibility.md) — the menu keyboard, ARIA, focus return, overlays, motion.
- [Reactivity and batching](docs/reactivity-and-batching.md) — how the pipeline coalesces bursts, `reinit()` vs `update()`, mass updates.
- [SPEC](docs/SPEC.md) — full design intent and the decisions log.

## Install

```
npm install @keenmate/web-components-core
```

One runtime dependency, **`@floating-ui/dom`**, used only by the `/positioning` subpath, so it
stays out of the base import graph unless you position. The logging engine is vendored.

## Quick start

```ts
import { BlissElement, define, toInt, toText, type InputDef } from '@keenmate/web-components-core';

class HelloCounter extends BlissElement {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'label', attribute: 'label', converter: toText({ default: 'Clicks' }), on: 'update' },
    { configKey: 'count', attribute: 'count', converter: toInt({ min: 0, default: 0 }), on: 'update', shouldReflect: true },
  ];

  #output?: HTMLElement;

  protected override reinit(): void {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML = '<button part="button"></button>';
    this.#output = root.querySelector('button')!;
    this.#render();
  }

  protected override update(): void {
    this.#render();
  }

  #render(): void {
    this.#output!.textContent = `${this.config.label}: ${this.config.count}`;
  }
}

define('hello-counter', HelloCounter);
```

Each input is one row: its converter parses the attribute (`<hello-counter count="3">`) **and**
validates the property (`el.count = 3`), so both entry points share one pipeline. A burst of
changes coalesces into one `update()`; an invalid value warns, keeps the previous one and fires
`input-rejected`. See [usage.md](docs/usage.md) for the lifecycle, events and the rest of the API.

## Browser support

Modern evergreen browsers with native custom elements, shadow DOM, `adoptedStyleSheets` (a `<style>` fallback is
built in) and CSS `@layer`. The standalone colour fallbacks of `/menu`, `/dialog` and the sheet / drawer chrome use CSS
relative-colour syntax (`oklch(from …)`) and `light-dark()`, the same floor as `@keenmate/base-css-variables` 2.x:

- Chrome / Edge 123+
- Firefox 128+
- Safari 18+

SSR-safe: every entry point imports without a DOM. No polyfills shipped.

## About

Authored and maintained by [Keenmate s.r.o.](https://keenmate.com/).
The library ships standalone with sensible light/dark defaults for what it renders (the shared
menu); when mounted inside [Pure Admin](https://pureadmin.io/) — or any
host that publishes the `--base-*` taxonomy via
[`@keenmate/theme-designer`](https://www.npmjs.com/package/@keenmate/theme-designer) — it adopts the host's colors,
typography, and sizing automatically. There is no runtime
dependency on Pure Admin; the integration is opt-in via CSS
variables.

## Built with BlissFramework

Follows the [BlissFramework component guidelines](https://blissframework.dev/)
for structure, naming, theming and documentation.

## License

MIT — see [LICENSE](LICENSE).
