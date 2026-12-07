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

## What's New in v1.1.0

Upgrade guide: the [1.1.0 release notes](release-notes/1.1.0.md); full list: the [CHANGELOG 1.1.0 section](CHANGELOG.md).

An additive release: nothing changes for existing code. Core takes over two more things the components each built for themselves, the transient message and the value lists of their shared attributes.

- **Messages — `createMessage()`, one transient message per component** — web-multiselect (a floating toast under the control) and web-daterangepicker (an alert strip inside the calendar) each had their own `showMessage()`, and they had drifted: a string was plain text in one and HTML in the other, and they differed in defaults, dismissal and screen-reader announcement. `/positioning` now has `createMessage(host, { prefix, mode })`. Core owns the behaviour and the component decides where the message sits: `inline` (a strip in its own layout with a ✕) or `floating` (anchored to the control, pinned to the bottom of the screen while a phone sheet is open, dismissed by a tap). A string is always plain text and an element is rich content. Buttons go in `show(…, { actions })` as core action items and run through the component's action handling, so a click fires its `action` event with `source: 'message'`. The message is announced (assertive for `danger` / `warning`), `isDismissible: false` removes the ✕ and the tap, and only one is shown at a time. A floating message can match the control's width (`matchWidth`) and is always capped to the space on screen. Core ships no CSS: the component styles its `<prefix>__message…` classes, sized by `--<prefix>-message-width` / `-min-width` / `-max-width`.
- **Value lists — `PLACEMENTS`, `SEARCH_MATCHES`, `SEARCH_BEHAVIORS`, `VALUE_FORMATS`, `PRESENTATIONS`, `OPEN_TRIGGERS`** — Several attributes take the same set of values in more than one component, and each component kept its own copy of the list: the 12 floating-ui placements in four components, the search modes in two, `value-format` in two, `presentation` in three and `open-trigger` in three. Core now exports each list once, and a component writes `toEnum(PLACEMENTS, { default: 'top-start' })`. A new value in core then reaches every component, and a component that offers only part of a list types it against core's, so a typo fails the build. `SearchMatch`, `SearchBehavior`, `FormValueFormat` and `Presentation` are now derived from the lists; their values are unchanged.
- **`isLabels` — one check for the `labels` attribute** — The `labels` input is a flat object of strings, but four components didn't check that: commandpalette accepted any object, and daterangepicker, treeview and grid didn't validate at all, so `labels='{"x":5}'` got through. multiselect, editor and dropzone each had their own copy of the check. `/locale` now exports `isLabels`, used as `toObject({ validate: isLabels })`, the same way `icons` uses `isIconMap`.
- **Demo — MS · Messages** — A new example page shows the inline strip and the floating toast across placements and widths. A small demo component shows the common case: picking a 4th item when 3 are allowed, through `beforeSelectCallback`, with translated texts and responsive rules that switch the message from a toast to an inline strip as the element narrows.

## What's New in v1.0.0

Upgrade guide: the [1.0.0 release notes](release-notes/1.0.0.md); full list: the [CHANGELOG 1.0.0 section](CHANGELOG.md).

The first stable release. After 29 release candidates the input model, `BlissElement` and the shared modules are what every Keenmate component builds on, and the public API in `docs/usage.md` now follows SemVer. The last round settles how a page configures core: every page-wide setting is a `window.components.*` property.

- **Page settings — `window.components.breakpoints` and `.theme` replace the setter functions** — Core's page-wide knobs were mostly `window.components.*` properties (`motion`, `locale`, `icons`, `logging`), but two families were functions: `configureBreakpoints(map)` and `setThemeMode(mode)` / `getThemeMode()`. They are now `window.components.breakpoints = map` (`null` restores the `--base-breakpoint-*` tokens) and `window.components.theme = 'dark' | 'light' | 'auto'`. Like the others they are non-enumerable accessors shared by every copy of core on the page, a value assigned before core loads is adopted, an invalid value warns and is ignored, and `/testing`'s `resetPageState()` resets them. Behaviour is unchanged; `BREAKPOINTS_CHANGE_EVENT` is no longer exported (`observeEnvironment()` hears the change).
- **`window.components.os` — set the OS family instead of detecting it** — `'windows' | 'macos' | 'linux' | 'ios' | 'android'` decides `env.os` / `isApple`, so which key `Mod` means and whether shortcuts read `⌘K` or `Ctrl+K`, for an embedded browser or a test run that knows better; `'auto'` detects. A change re-notifies `environmentChanged()`. Third-party code that reads `navigator.platform` itself doesn't follow it, so web-editor now maps ProseMirror's `Mod` keys from core.
- **Responsive — `container` keys in px** — The `container` axis of a responsive map was three named buckets on the element's own width (`narrow` < 480 ≤ `medium` < 768 ≤ `wide`); a different line meant moving `--base-container-narrow`, which moved it for every rule on that element. Now a key can be a line of its own: `'<360'` while the element is narrower than 360px, `'>=900'` from 900px up — `responsive='{"container":{"<360":{"badgesDisplayMode":"count"}}}'`. Every matching key applies, the tightest last, and the element re-runs its rules only when its width crosses a line its maps use. It replaces the components' own width-threshold attributes (web-multiselect `collapse-badges-below`, web-daterangepicker `compact-below`).
- **OS detection — WebKit on Windows is not a Mac** — Detection now reads `navigator.platform` before the user-agent string. Playwright's WebKit on Windows and Linux keeps a "Macintosh … Safari" user agent, so every component's WebKit run treated `Mod` as ⌘ and labelled shortcuts `⌃K`. Android and the iPad correction are unchanged.
- **API freeze — what's public is documented** — Every export is in `docs/usage.md`'s API index; `TOOLTIP_HIDING_CLASS` became internal, positional callback parameters are named `*Callback`, and `/testing`'s `listen()` option `withTwins` is `shouldRecordOnHandlers`.

Earlier releases: [1.0.0-rc29](release-notes/1.0.0-rc29.md), [1.0.0-rc28](release-notes/1.0.0-rc28.md), [1.0.0-rc27](release-notes/1.0.0-rc27.md), [1.0.0-rc26](release-notes/1.0.0-rc26.md), [1.0.0-rc25](release-notes/1.0.0-rc25.md), [1.0.0-rc24](release-notes/1.0.0-rc24.md), [1.0.0-rc22](release-notes/1.0.0-rc22.md), [1.0.0-rc21](release-notes/1.0.0-rc21.md), [1.0.0-rc20](release-notes/1.0.0-rc20.md), [1.0.0-rc19](release-notes/1.0.0-rc19.md), [1.0.0-rc18](release-notes/1.0.0-rc18.md), [1.0.0-rc17](release-notes/1.0.0-rc17.md), [1.0.0-rc16](release-notes/1.0.0-rc16.md), [1.0.0-rc15](release-notes/1.0.0-rc15.md), [1.0.0-rc14](release-notes/1.0.0-rc14.md), [CHANGELOG](CHANGELOG.md).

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
