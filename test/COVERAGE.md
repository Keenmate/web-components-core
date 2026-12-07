# E2E Test Coverage Checklist

Tracks which features of `@keenmate/web-components-core` have end-to-end (real-browser) coverage in
`e2e/`. Each row is one observable behaviour. Status legend:

- `✗` — no coverage
- `△` — partial coverage (some paths)
- `✓` — covered

**Spec** points at the file under `e2e/`, **Fixture** at the dedicated minimal page under `test/`
(styled by `test/test-fixtures.css`, no example chrome — the devkit kit is not injected there). Specs
hit **no example pages**, only fixtures; the one exception is `examples.spec.ts`, a smoke test of the
example site (pages load, demo elements defined, kit chrome present — nothing behavioural). Fixture
elements are test-only and never import the example pages' `examples-*-card.ts`, so examples and tests
evolve independently. Unit tests (`src/**/*.test.ts`, jsdom) cover the same behaviour at the module
level; the e2e suite is for what needs a real browser (layout, focus, ElementInternals, media queries,
shadow DOM event paths).

Bugs and friction found while writing the tests go in [`NOTES.md`](NOTES.md).

---

## 1. Input table & converters

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Attribute and property writes share one pipeline (toInt) | ✓ | `inputs.spec.ts` | `inputs.html` |
| Reflection of a property write (`shouldReflect`) | ✓ | `inputs.spec.ts` | `inputs.html` |
| Removing an attribute resets to the default | ✓ | `inputs.spec.ts` | `inputs.html` |
| Non-reflected input leaves the attribute alone | ✓ | `inputs.spec.ts` | `inputs.html` |
| toList reflects as a joined list | ✓ | `inputs.spec.ts` | `inputs.html` |
| toBool('presence') reflects as presence / removal | ✓ | `inputs.spec.ts` | `inputs.html` |
| toText / toEnum attribute parsing (valid values) | △ | `inputs.spec.ts` | `inputs.html` |
| toFunction callback input: set re-renders, null clears | ✓ | `inputs.spec.ts` | `inputs.html` |
| Invalid attribute on reflected input: warn, keep, write back | ✓ | `inputs.spec.ts` | `inputs.html` |
| Invalid attribute on non-reflected input: warn, keep, markup untouched | ✓ | `inputs.spec.ts` | `inputs.html` |
| Invalid property value (toInt range, toEnum): warn, keep | ✓ | `inputs.spec.ts` | `inputs.html` |
| Valid write after invalid ones is accepted silently | ✓ | `inputs.spec.ts` | `inputs.html` |
| Invalid value BEFORE any valid one keeps the default | ✗ | | |
| `input-rejected` fires before the write returns (attribute + property); `setProperties()` returns the list | ✓ | `inputs.spec.ts` | `inputs.html` |

## 2. Reactivity & batching

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| `on: 'update'` → update(partial) with only changed keys | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| `on: 'reinit'` → full rebuild | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| `on: 'none'` → stored, no hook | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| Mixed batch → reinit only (update partial suppressed) | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| Loose writes coalesce on the microtask (0 sync calls, 1 merged partial) | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| One flush per tick across awaited writes | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| setProperties() / batch() flush synchronously as one call | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| whenSettled() read-after-write | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| flush() in an imperative method (stale vs fresh read) | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| Configure detached then append → one build with the full config | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| getBatchValuesCallback presets (same batch, reflected) | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| Explicit write in the same batch beats the preset | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| getLiveValue: getter = live state, config = assigned value | ✓ | `reactivity.spec.ts` | `reactivity.html` |
| getLiveValue: read while staged returns the assignment | ✓ | `reactivity.spec.ts` | `reactivity.html` |

## 3. Lifecycle (defer / ready / moves / removal / destroy / hook errors)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| First build order reinit → connect → onReady twin → ready event → whenReady() | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| isReady false sync after append, true one microtask later | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| ready event detail.element === el; `[ready]` attr; `:state(ready)` | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| After build: reinit-level → reinit, update-level → update, mixed → reinit | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| defer holds the first build (no hooks while held) | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| release() builds once with everything set while held | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Removing the `defer` attribute releases | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| defer is latched after the first build | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| DOM move / reorder → disconnect + connect, no rebuild, transient state survives | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Config changed while detached applies on reconnect, before connect() | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| removedCallback: never on a synchronous move, fires after real removal | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Re-add after removedCallback → connect only (no forced reinit) | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| destroy() → disconnect → destroyCallback, isDestroyed | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| destroy() idempotent; writes after destroy run no hooks, whenSettled still resolves | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Reconnect after destroy warns ("was destroyed") and stays inert | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Throwing reinit() rethrown to the flusher; owed rebuild retried on next flush | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Failed FIRST build: no connect()/ready until a flush succeeds | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |
| Failed first build inside connectedCallback surfaces as an uncaught page error | ✓ | `lifecycle.spec.ts` | `lifecycle.html` |

## 4. Environment & responsive rules

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| getEnvironment()/classifyDevice(): mouse = desktop at any width, breakpoint follows width | ✓ | `responsive.spec.ts` | `environment.html` |
| observeEnvironment (discrete, category flip only) vs observeViewport (every size change) | ✓ | `responsive.spec.ts` | `environment.html` |
| classifyDevice on simulated snapshots (touch short side, mouse = desktop) | ✓ | `responsive.spec.ts` | `environment.html` |
| OS from navigator.platform before the UA (WebKit on Windows = windows, `Mod+K` → `Ctrl+K`); window.components.os override + back; set before core loads = adopted | ✓ | `responsive.spec.ts` | `environment.html` |
| window.components.breakpoints moves lines globally; null restores the bucket; set before core loads = adopted | ✓ | `responsive.spec.ts` | `environment.html` |
| resolvePresentation: map per class, defaults, forced mode | ✓ | `responsive.spec.ts` | `environment.html` |
| Touch emulation: iPad portrait = tablet device / mobile bucket; iPhone 13 = mobile / mobile | ✓ | `responsive.spec.ts` | `responsive.html` |
| Instance responsive map: breakpoint axis, device entry beats breakpoint entry, reinit on on:'reinit' key | ✓ | `responsive.spec.ts` | `responsive.html` |
| Base shows through when no map entry applies (ctx.config = base) | ✓ | `responsive.spec.ts` | `responsive.html` |
| Precedence page map → page cb → tag map → tag cb → explicit attr → instance map → instance cb (key by key) | ✓ | `responsive.spec.ts` | `responsive.html` |
| Responsive overrides never reflect | ✓ | `responsive.spec.ts` | `responsive.html` |
| Instance callback `null` = ignore page rules | ✓ | `responsive.spec.ts` | `responsive.html` |
| Dropping a layer restores the base; page rules don't leak across tags with other keys | ✓ | `responsive.spec.ts` | `responsive.html` |
| Instance callback on a custom width re-runs continuously; update() only on a changed result | ✓ | `responsive.spec.ts` | `responsive.html` |
| Fixture fits a 390px viewport (no horizontal overflow under iPhone emulation) | ✓ | `responsive.spec.ts` | `responsive.html` |

## 5. Forms (association, disabled, validity)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| el.form honours form="id"; light-DOM hidden inputs submit (inside + outside) | ✓ | `forms.spec.ts` | `forms.html` |
| Component formResetCallback; delegated change sees target.form | ✓ | `forms.spec.ts` | `forms.html` |
| isDisabled reflects; fieldset never writes isDisabled; disabledChanged only on flips; disabled drops out of FormData | ✓ | `forms.spec.ts` | `forms.html` |
| Non-reflecting isDisabled on a form-associated class warns once per class | ✓ | `forms.spec.ts` | `forms.html` |
| setFormatError: :invalid/customError, blocks submit unless novalidate, message sources, foreign anchor rejected, null clears | ✓ | `forms.spec.ts` | `forms.html` |
| Not form-associated: no-constraint validity answers, el.form === null inside a <form> | ✓ | `forms.spec.ts` | `forms.html` |
| Labels: label click focuses the validity anchor (button anchor clicked once), anchor named after the host (aria-labelledby > aria-label > labels), own name restored, late label re-read on focus, disabled ignores | ✓ | `forms.spec.ts` | `forms.html` |

## 6. Page-wide controls (registry, logging, loader, style injection)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| window.components: tag keys only, non-enumerable logging / renderLoadingCallback | ✓ | `page.spec.ts` | `page-wide.html` |
| Registry entry created before core loaded is adopted (same object, props kept) | ✓ | `page.spec.ts` | `page-wide.html` |
| Custom CSS: page layer `window.components[tag].customStyles` (`@import` of a real file) / `.getCustomStylesCallback(ctx)` per instance, instance layer after it, live update + later instances, beats `@layer component` | ✓ | `custom-styles.spec.ts` | `custom-styles.html` |
| Custom CSS `@import` also linked in the document head, so its `@font-face` registers (Chromium ignores it in a shadow root); removed with the last user | ✓ | `custom-styles.spec.ts` | `custom-styles.html` |
| getInstances() connect order (add / move re-tracks last / remove); getConnectedTags(); shouldAutoDefine:false + register() | ✓ | `page.spec.ts` | `page-wide.html` |
| Logging: default warn; [TAG:CAT] #id labels; invalid attr routed to INIT (or CORE:ELEMENT without a bundle) | ✓ | `page.spec.ts` | `page-wide.html` |
| Logging: page switch (CORE included), per instance, per tag, per category | ✓ | `page.spec.ts` | `page-wide.html` |
| Loader precedence instance > page > default; role/aria-label; throwing hook → logged + default; cleanup; remove() restores | ✓ | `page.spec.ts` | `page-wide.html` |
| adoptStyles shares one sheet; createStyleElement replaces in place, null removes | ✓ | `page.spec.ts` | `page-wide.html` |

## 7. Events & before-callbacks

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| emit(): twin first with the detail, then listeners (same object), el.on(), bubbles to parent + document | ✓ | `events.spec.ts` | `events.html` |
| Event detail: enumerable eventContext() extras, non-enumerable controller/element | ✓ | `events.spec.ts` | `events.html` |
| Throwing twin logged (console.error), DOM event still fires | ✓ | `events.spec.ts` | `events.html` |
| Non-composed event stops at a shadow root; composed row leaks out | ✓ | `events.spec.ts` | `events.html` |
| runBeforeCallback: unset/undefined continue, false rejects, value replaces, async awaited, throw rejects + logs | ✓ | `events.spec.ts` | `events.html` |
| runBeforeCallbackEager: sync hook same tick, redirect, async deferred, sync false | ✓ | `events.spec.ts` | `events.html` |

## 8. Actions (`/actions`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| runAction order beforeActionCallback → onClick → built-in → twin → action event; aria-busy during | ✓ | `actions.spec.ts` | `actions.html` |
| beforeActionCallback false cancels | ✓ | `actions.spec.ts` | `actions.html` |
| Throwing onClick / built-in logged, event still fires | ✓ | `actions.spec.ts` | `actions.html` |
| Busy guard: second activation during async before-callback ignored | ✓ | `actions.spec.ts` | `actions.html` |
| resolveActionItem: component-default disabled, hidden items, toggle aria-pressed | ✓ | `actions.spec.ts` | `actions.html` |
| HTML data-action button joins in; extra data-* → detail.dataset, source "message" | ✓ | `actions.spec.ts` | `actions.html` |

## 9. Menu (`/menu`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| openMenu context menu: roles, named divider, disabled callback, menuitemcheckbox, danger; leaf closes then runs | ✓ | `menu.spec.ts` | `menu.html` |
| Menu toggle keeps menu open + re-renders; Escape closes; beforeActionCallback veto | ✓ | `menu.spec.ts` | `menu.html` |
| Submenus static (2 levels) + lazy getChildrenCallback (loading row); outside-click dismiss | ✓ | `menu.spec.ts` | `menu.html` |
| Menu keyboard: Shift+F10, Home/End/arrows skip disabled + wrap, → / ← submenu, shortcut key, Tab closes, focus return | ✓ | `menu.spec.ts` | `menu.html` |
| Dropdown from a button: keyboard activation focuses first item; hidden item omitted | ✓ | `menu.spec.ts` | `menu.html` |
| Menu theming: page --km-menu-* + per-instance --_km-menu-* layer | ✓ | `menu.spec.ts` | `menu.html` |
| Phone bottom sheet (`presentation: 'auto'`, touch 390x844): full width at the bottom, header, 44px rows, scroll lock; drill-in + Back row; backdrop (no click-through) / close button / Escape / phone Back close + focus return; `'floating'` opt-out; desktop unchanged, `'sheet'` forced | ✓ | `menu-sheet.spec.ts` | `menu-sheet.html` |
| Menu dismiss on scroll / window blur | ✗ | | |

## 10. Positioning (`/positioning`: tooltip, popover, anchor)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| createTooltip: shows on hover, hides on leave; portaled to body, position: fixed | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| createTooltip: shows on keyboard focus, hides on blur | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| Escape: a focus-shown tooltip in an open routed panel takes the first press (panel + focus stay), the panel the second; hover-shown hides with the panel | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| Follow-cursor + show delay: a stationary hover anchors at the cursor, not the trigger corner | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| Follow-cursor: tracks the pointer across the trigger | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| createTooltip exit fade: stays mounted + pointer-events none, removed after the token duration; mid-fade opacity < 1 | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| createTooltip: a show mid-fade cancels it (same element, never removed) | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| createTooltip: `data-motion="none"` section → removed at once | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| createTooltip: `data-placement` = resolved placement (top at the viewport edge → bottom) | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| BlissElement-owned tooltip (connect build, on:'reinit' rebuild) | ✓ | `tooltip.spec.ts` | `tooltip.html` |
| createMessage floating: under the control at the placement (8px), flips when the side has no room, fades in | ✓ | `message.spec.ts` | `message.html` |
| createMessage floating `matchWidth` min / exact against the control; width capped to the screen (360px viewport) | ✓ | `message.spec.ts` | `message.html` |
| createMessage floating pinned (`isPinnedCallback`) → `--pinned`; tap dismisses + removed after the exit animation; `isDismissible: false` keeps it; `autoHideMs` | ✓ | `message.spec.ts` | `message.html` |
| createMessage inline: close button removes it, none with `isDismissible: false`; actions → `actionCallback` with the item, then hide | ✓ | `message.spec.ts` | `message.html` |
| createMessage content: a string stays text (HTML string shows its tags); an element is rich, its `[data-action]` runs the callback | ✓ | `message.spec.ts` | `message.html` |
| createPopover: portaled, open/close/toggle, outside-click (page handler) | ✓ | `popover.spec.ts` | `popover.html` |
| createPopover: placement + offset + matchWidth exact | △ (exact only) | `popover.spec.ts` | `popover.html` |
| createPopover: close() puts back anchor's inline sizes (maxHeight / matchWidth) | ✓ | `popover.spec.ts` | `popover.html` |
| createPopover: ShadowRoot container, visibleClass after placement, close on a scroll inside a shadow root | ✓ | `popover.spec.ts` | `popover.html` |
| createPopover: a reference removed while open closes it (`'reference-removed'`) | ✓ | `popover.spec.ts` | `popover.html` |
| anchor(): fixed, resolved left/top, placement + offset; re-anchor | ✓ | `anchor.spec.ts` | `anchor.html` |

## 11. Null-clear contract

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Null-clear: getEngineConfig preserves null → engine reverts to default; delete-null loop contrast | ✓ | `nullclear.spec.ts` | `nullclear.html` |

## 12. Search (`/search`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| /search normalized vs case-insensitive matching + highlight | ✓ | `search.spec.ts` | `search.html` |
| matchesSearchTerm lazy prepared value skipped for regex | ✓ | `search.spec.ts` | `search.html` |
| Regex compiler keeps last valid pattern | ✓ | `search.spec.ts` | `search.html` |
| findHighlightRanges NFC text from NFD input; wrapRanges escape | ✓ | `search.spec.ts` | `search.html` |
| getSearchTermCallback RegExp raw; object → none + objectTermCallback | ✓ | `search.spec.ts` | `search.html` |

## 13. Real-browser regressions

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| el.form null on non-form-associated BlissElement | ✓ | `core-regressions.spec.ts` | `regressions.html` |
| Throwing environment listener doesn't stop others (discrete + viewport) | ✓ | `core-regressions.spec.ts` | `regressions.html` |
| Throwing theme listener doesn't stop others | ✓ | `core-regressions.spec.ts` | `regressions.html` |
| setProperties() warns about a non-input key (other keys still apply) | ✓ | `core-regressions.spec.ts` | `regressions.html` |
| Invalid `motion` first in markup keeps the later attributes (upgrade + parser) — review E-01 | ✓ | `core-regressions.spec.ts` | `regressions.html` |

## 13b. Container scroll (`scrollIntoContainer` / `findScrollContainer`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Light-DOM scroller around a shadow host found; page doesn't move | ✓ | `scroll.spec.ts` | `scroll.html` |
| Native scrollIntoView moves the page, scrollIntoContainer doesn't | ✓ | `scroll.spec.ts` | `scroll.html` |
| Slotted row → shadow scroller around the slot | ✓ | `scroll.spec.ts` | `scroll.html` |
| nearest: bottom aligns inside borders; visible row stays | ✓ | `scroll.spec.ts` | `scroll.html` |
| scroll-padding-top (sticky header) / scroll-margin-top honoured | ✓ | `scroll.spec.ts` | `scroll.html` |
| No scrollTo when nothing moves | ✓ | `scroll.spec.ts` | `scroll.html` |
| RTL inline start = right edge | ✓ | `scroll.spec.ts` | `scroll.html` |
| shouldRevealContainer (off by default) | ✓ | `scroll.spec.ts` | `scroll.html` |
| No container → page gets the caller's block (center) | ✓ | `scroll.spec.ts` | `scroll.html` |
| Element inside an iframe → the iframe's scroller | ✓ | `scroll.spec.ts` | `scroll.html` |
| A redundant call doesn't disturb a running smooth scroll | ✗ | — | headless Chromium doesn't animate smooth scroll |

## 13c. Motion level (`motion`, `window.components.motion`, `data-motion`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Default keeps the component's own speed | ✓ | `motion.spec.ts` | `motion.html` |
| none / snappy / smooth on the element (computed durations, scroll behaviour) | ✓ | `motion.spec.ts` | `motion.html` |
| Property switches live; auto removes data-motion | ✓ | `motion.spec.ts` | `motion.html` |
| Page-wide level; the element's own level wins | ✓ | `motion.spec.ts` | `motion.html` |
| data-motion on a section without base-css-variables | ✓ | `motion.spec.ts` | `motion.html` |
| Component nested in another's shadow root | ✓ | `motion.spec.ts` | `motion.html` |
| OS reduced motion beats motion="smooth" | ✓ | `motion.spec.ts` | `motion.html` |

## 13d. Body scroll lock (`lockBodyScroll`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Pinned page keeps its position and doesn't scroll (wheel) | ✓ | `scroll-lock.spec.ts` | `scroll-lock.html` |
| Release unpins and restores the scroll position | ✓ | `scroll-lock.spec.ts` | `scroll-lock.html` |
| A lock held by another copy of core keeps the page pinned | ✓ | `scroll-lock.spec.ts` | `scroll-lock.html` |
| A page wider than the viewport can't scroll sideways while locked; `<html>` `overflow-x` restored | ✓ | `scroll-lock.spec.ts` | `scroll-lock.html` |
| A classic desktop scrollbar is compensated by `padding-right` (on top of the page's own); width doesn't shift | ✓ | `scroll-lock-scrollbar.spec.ts` | `scroll-lock.html` |
| A phone page wider than the screen gets no `padding-right`; layout doesn't shift | ✓ | `scroll-lock-scrollbar.spec.ts` | `scroll-lock-phone.html` |
| The jump back is instant under `scroll-behavior: smooth` | unit | `scroll-lock.test.ts` | Chromium reports a smooth scroll's destination immediately |
| iOS Safari touch scrolling blocked | ✗ | — | needs a real iOS device |

## 13e. Upgrade order (`upgrade.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Pre-upgrade properties win over initial attributes, incl. `motion` / `themeSource` / `onReady`; `:state(ready)` | ✓ | `upgrade.spec.ts` | `upgrade.html` |
| A component's own accessor (`value`) assigned before upgrade reaches its setter (private field) before the first build | ✓ | `upgrade.spec.ts` | `upgrade.html` |
| `setAttribute()` after upgrade, before the first connect, still applies | ✓ | `upgrade.spec.ts` | `upgrade.html` |
| Appended into `<fieldset disabled>`: the first build sees it disabled, no `update()` first | ✓ | `upgrade.spec.ts` | `upgrade.html` |

## 13f. Panels inside a modal `<dialog>` (top layer)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Popover from a trigger in `dialog.showModal()` mounts in the dialog, above the backdrop, clickable | ✓ | `dialog.spec.ts` | `dialog.html` |
| Tooltip on a trigger in the dialog renders above it | ✓ | `dialog.spec.ts` | `dialog.html` |
| Menu hosted in the dialog: items clickable | ✓ | `dialog.spec.ts` | `dialog.html` |

## 13g. Modal session + `/dialog`

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Own panel in a shadow root: focus in, Tab / Shift+Tab cycle, page + shadow siblings inert, backdrop click / Escape close, focus returns | ✓ | `modal.spec.ts` | `modal.html` |
| Dropdown portaled to `<body>` from inside: not inert, clickable, closes first on Escape | ✓ | `modal.spec.ts` | `modal.html` |
| Page scroll locked while open | ✓ | `modal.spec.ts` | `modal.html` |
| `promptDialog`: validation message, Enter submits, focus returns | ✓ | `modal.spec.ts` | `modal.html` |
| `confirmDialog` danger: focus on Cancel, Escape = false, Delete = true | ✓ | `modal.spec.ts` | `modal.html` |
| Desktop centered card sized to content, `z-index` 7000; phone bottom sheet | ✓ | `modal.spec.ts` | `modal.html` |
| Ghost click: a sheet opened on the press — real tap picks the option without the guard; `isOpenedByPointer` swallows it, the next tap works | ✓ | `modal.spec.ts` | `modal.html` |
| `announce()`: one shared `role=status` region, visually hidden, never inert while a modal makes the page inert; the same text twice is cleared + rewritten | ✓ | `modal.spec.ts` | `modal.html` |
| Contract fallbacks without `base-variables.css` (713cb52), light + dark: `/dialog` bg / border / prompt-field border + `/menu` border resolve (not transparent), prompt field `min-height` 35px, menu bg `#fff` / `#1e293b`, text `#334155` / `#f1f5f9` | ✓ | `contract-fallbacks.spec.ts` | `dialog.html` |
| `createFormInputs` + `formatFormValue` through a real GET submit: json / array (`name[]`) / text, disabled + cleared name submit nothing, inputs reused, two same-name fields without ids, throwing callback submits `''` | ✓ | `form-inputs.spec.ts` | `form-inputs.html` |

## 13u. Render-callback results (`render-slot.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Memoized repaints keep a focused custom input + its value; a new key re-runs the hook without rewriting the same HTML; `false` hides; `null` draws the default | ✓ | `render-slot.spec.ts` | `render-slot.html` |

## 13t. Controller facade (`controller.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Empty answers before the build (`defer`), forwarded after `release()`, the same object on an event detail, only the declared keys, frozen | ✓ | `controller.spec.ts` | `controller.html` |

## 13s. Icons (`icons.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| A built-in name → masked from its `--base-icon-*` token, `currentColor`, 1em; unset token → transparent; emoji text; svg raw | ✓ | `icons.spec.ts` | `icons.html` |
| `window.components.renderIconCallback` maps an app name (gets the component); other class names → `<i class="<prefix>__icon …">` | ✓ | `icons.spec.ts` | `icons.html` |
| `/menu` renders an item icon name through `renderIcon`, an emoji as text | ✓ | `icons.spec.ts` | `icons.html` |
| Icon maps: a component's `defaults` (built-in name / markup); `window.components.icons` (`<tag>.<name>` before `<name>`) assigned after render repaints via `iconsChanged()`; the `icons` JSON attribute beats the page map | ✓ | `icons.spec.ts` | `icons.html` |

## 13r. Clipboard (`clipboard.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| `copyText` through the Clipboard API (captured, the system clipboard untouched) | ✓ | `clipboard.spec.ts` | `clipboard.html` |
| API rejects → focused + selected textarea + `execCommand('copy')`, focus back on the button, textarea gone | ✓ | `clipboard.spec.ts` | `clipboard.html` |
| `readPasteText` from a `ClipboardEvent`: text/plain, CRLF → LF | ✓ | `clipboard.spec.ts` | `clipboard.html` |

## 13q. Scroll across a move (`keep-scroll.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| A moved list resets in Chromium (control); with `keepScrollAcrossMove` it stays, also after the next frame | ✓ | `keep-scroll.spec.ts` | `keep-scroll.html` |

## 13p. IME-safe text (`text-input.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Plain typing: one callback per keystroke; a plain Enter is not an IME Enter | ✓ | `text-input.spec.ts` | `text-input.html` |
| A CDP IME composition: no callback for the intermediate states, one for the committed text | ✓ | `text-input.spec.ts` | `text-input.html` |

## 13o. Layers + drawer preset (`layer.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| A layer covers past an `overflow: hidden` parent and above a z-indexed neighbour; component CSS + page token + host theme reach its shadow root | ✓ | `layer.spec.ts` | `layer.html` |
| `place()` in a transformed container lands at the viewport coordinates | ✓ | `layer.spec.ts` | `layer.html` |
| `customStylesOptions`: instance + page-wide custom CSS style the layer; main-handle refresh + page write follow; gone on `destroy()` | ✓ | `layer.spec.ts` | `layer.html` |
| Drawer `--end`: right edge, full height, modal tier, inert page, focus in; Escape slides out, focus returns | ✓ | `layer.spec.ts` | `layer.html` |
| Drawer `--start` in RTL: right edge; backdrop closes | ✓ | `layer.spec.ts` | `layer.html` |

## 13n. Drag (`drag.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Mouse reorder: threshold, drop indicator under the pointer, the drop isn't also a click; a wobble stays a click | ✓ | `drag.spec.ts` | `drag.html` |
| Auto-scroll at the list's bottom edge (page stays), hit test inside a shadow root, Escape cancels | ✓ | `drag.spec.ts` | `drag.html` |
| Touch (CDP): long press + move drags without scrolling the list; a quick swipe scrolls and never starts a drag | ✓ | `drag.spec.ts` | `drag.html` |
| `observePageDrag`: a file drag arms the zone, drop disarms; a text drag never arms | ✓ | `drag.spec.ts` | `drag.html` |

## 13m. Selection (`selection.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Real clicks: click / Shift / Ctrl(Cmd) / Ctrl+Shift, unselectable skipped in a range, a click on one is no change | ✓ | `selection.spec.ts` | `selection.html` |

## 13l. Virtual window (`virtual-window.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| 10 000 rows: only visible + overscan in the DOM, scroll height = header + full list | ✓ | `virtual-window.spec.ts` | `virtual-window.html` |
| Wheel scroll renders the rows under the viewport at the right place; `indexAt` agrees with the painted row; the page doesn't scroll | ✓ | `virtual-window.spec.ts` | `virtual-window.html` |
| `scrollToIndex` start lands below a sticky header; nearest leaves a visible row alone | ✓ | `virtual-window.spec.ts` | `virtual-window.html` |
| A taller scroller renders more rows (resize watch) | ✓ | `virtual-window.spec.ts` | `virtual-window.html` |

## 13k. Keyboard navigation (`a11y.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Active descendant inside a shadow root: focus stays in the input, disabled option skipped, option exposed + `aria-selected`, scrolled into the list (page doesn't move), Enter activates | ✓ | `a11y.spec.ts` | `a11y.html` |
| Roving toolbar: one tab stop, Left / Right, type-to-find, Tab leaves, Shift+Tab returns to the remembered item | ✓ | `a11y.spec.ts` | `a11y.html` |
| Roving grid: rows / columns, Home / End per row, no wrap past the last row, Ctrl+End, Tab leaves | ✓ | `a11y.spec.ts` | `a11y.html` |

## 13j. Locale + labels (`locale.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Browser locale → `Intl`-derived date pattern / 12h / week start / separators / month names; instance `locale` + `labels` win | ✓ | `locale.spec.ts` | `locale.html` |
| `labels.text()` never escaped (aria-label / textContent), `labels.html()` template = HTML, value escaped | ✓ | `locale.spec.ts` | `locale.html` |
| Assigning `window.components.locale` re-renders every live element via `localeChanged()`; page separators apply to all, instance labels / locale kept; non-enumerable | ✓ | `locale.spec.ts` | `locale.html` |
| `security.shouldEscapeLabels` turns an HTML label into text | ✓ | `locale.spec.ts` | `locale.html` |
| `parseNumber` with cs / de / en separators | ✓ | `locale.spec.ts` | `locale.html` |

## 13g. Overlay tree (`overlay-tree.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| A popover opened from inside another keeps its parent open | ✓ | `overlay-tree.spec.ts` | `overlay-tree.html` |
| Escape closes one level per press, focus returns to the opener | ✓ | `overlay-tree.spec.ts` | `overlay-tree.html` |
| A click whose propagation a page handler stops still closes the chain | ✓ | `overlay-tree.spec.ts` | `overlay-tree.html` |
| A press inside the outer panel closes only the inner one; outside both closes the chain | ✓ | `overlay-tree.spec.ts` | `overlay-tree.html` |
| A press on the trigger toggles (no close-then-reopen) | ✓ | `overlay-tree.spec.ts` | `overlay-tree.html` |
| Nested parent relation across shadow roots / copies of core, routing reasons, menu in the tree | unit | `active-overlay.test.ts`, `menu.test.ts` | — |

## 13h. Fixed containing blocks (`positioning-containing-block.spec.ts`)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| `contain: paint / layout / strict / content`, `content-visibility: auto`, `transform` trap a fixed child; core agrees (light + shadow DOM) | ✓ | `positioning-containing-block.spec.ts` | `containing-block.html` |
| `container-type`, `contain: size / style` don't trap; core agrees | ✓ | `positioning-containing-block.spec.ts` | `containing-block.html` |

## 13i. Review test-gap audit (2026-11-04)

The code review's test-gap lists, audited scenario by scenario; each new test names its
scenario (`E-23 #n`, …). Scenarios already covered elsewhere are mapped in the review notes.

| Review list | Unit | e2e (chromium) | Fixture |
| ----------- | ---- | -------------- | ------- |
| E-23 element lifecycle | `review-gaps-e23.test.ts` | `review-gaps-e23.spec.ts` | `upgrade.html` |
| I-18 inputs, events, responsive | `review-gaps-inputs.test.ts`, `review-gaps-responsive.test.ts` | `review-gaps-inputs.spec.ts` | `inputs.html` |
| V-19 environment, motion, theme, global, overlay, SSR | `review-gaps-{environment,element-size,motion,theme,ssr,global,overlay}.test.ts` | `review-gaps-v19.spec.ts` | `motion.html`, `scroll-lock.html` |
| D-29 dom helpers, positioning | `review-gaps-dom.test.ts`, `review-gaps-positioning.test.ts` | `positioning-gaps.spec.ts` | `positioning-gaps.html` |
| A-27 actions, menu, search | `review-gaps-{actions,menu,search}.test.ts` | `review-gaps-{menu,search,actions}.spec.ts` | `menu-review-gaps.html`, `search.html`, `actions-shared.html` |

## 14. Example site (smoke only)

| Feature | Status | Spec | Fixture |
| ------- | :----: | ---- | ------- |
| Example site smoke: index 12 cards, every page loads + elements defined, kit chrome | ✓ | `examples.spec.ts` | (example pages) |
