## Positioning (`src/positioning/`, SPEC §12.2 — implemented)

`@keenmate/web-components-core/positioning` is a subpath over one pinned
`@floating-ui/dom`. `anchor(floating, reference, opts)` is the low-level
primitive (`'fixed'` default; `offset→size→flip→shift` middleware;
`matchWidth: 'min'|'exact'`; `lockPlacement: PlacementLock` → `'initial'` = `flip({ fallbackStrategy:
'initialPlacement' })`, `'freeze'` = flip once then pin the resolved placement;
`beforeComputeCallback` per-frame hook (publish reference width to a CSS var / clamp
before measuring); theme inheritance for portaled layers per C-CS-10 (`data-theme`, `data-bs-theme`, and core's own host mirrors `data-context-theme` / `data-motion`);
optional `platform` escape hatch) returning `{ update, destroy }`.
Default `offset` (none given): the page token `--base-dropdown-offset` (base-css-variables 2.0.1+),
read once per anchor on the reference element (else the panel) via `dropdown-offset.ts` — inherits, so a
page / section / component host can override it; `4` when unset. Tooltips keep their own `8`; a point menu `0`.
`PLACEMENTS` (`types.ts`) = the 12 placement values; a component's `*-placement` input is
`toEnum(PLACEMENTS, { default })` (one value, not side + align; follow-cursor is a separate boolean).
`createTooltip()` (hover/focus + delay + `shouldFollowCursor` via `VirtualElement`;
`beforeShowCallback` to dismiss an overlapping tooltip; `ShadowRoot` container for
shadow-scoped tooltip CSS/vars; delegated mode `selector` = ONE tooltip for every `closest(selector)` target under a root (element or shadow root), `content(target)` resolved per show, empty = none, `beforeShowCallback` → `false` cancels, `shouldToggleOnTap` ignores the emulated hover after a touch; Escape on `window` capture — a FOCUS-shown tooltip (`isFocusShown`) takes the first press alone (`preventDefault()`, the overlay router then skips it; WCAG 1.4.13), a hover-shown one hides and lets it through; exit fade = `km-tooltip--hiding` + stays mounted / anchored until
its own `opacity` transitionend or a timeout of its computed transition, 0s → at once, a show mid-fade cancels it; `TOOLTIP_CSS`
in `@layer component` + `:where()` adopted into the container root only where `CSS.supports` exists — jsdom's parser rejects
`@layer` blocks; `data-placement` = the resolved placement via `onPlaced`; unit `tooltip-motion.test.ts`; `shouldHideOnScroll` (default TRUE, G9b) = `watchScrollClose()` while visible
(re-baselined per delegated target, stopped on hide), `isInside` = the tooltip element, a FOCUS-shown tooltip exempt (WCAG 1.4.13 — keyboard nav scrolling the next item in keeps it); unit `tooltip-scroll.test.ts`, e2e `tooltip.spec.ts` "hide on scroll") and `createPopover()` are thin wrappers. `createPopover()`
keeps three things apart: OPEN (state, overlay tree, `visibleClass` + inline `visibility: hidden`
until the first placement), MOUNTED (append / remove per open, or `shouldKeepMounted`) and
ANCHORED (`setAnchored()` / `reanchor()`; un-anchoring restores the panel's own position / left /
top); closes on scroll / resize optionally (the scroll rule is `watchScrollClose()` in `scroll-close.ts`, shared with `/menu` and `createTooltip`); `onClose(reason)` dispatched for every close. `anchor().destroy()` puts back the inline sizes it wrote (`createSizeWriter`), and `position` / `left` / `top` with `shouldRestorePlacement`. `maxWidth` / `maxHeight` `{ cap }` → `min(cap, available)`; `referenceWidthVar` publishes the reference width per frame. The big
component panels don't use `createPopover()` yet: `docs/review/2026-11-06-createpopover-fit.md`. Decisions: follow-cursor is a
tooltip option not a preset; the bespoke shadow-DOM platform was NOT ported (1.8
handles it + the `platform` hatch — a component with a genuinely custom platform,
like web-multiselect's narrowed fixed-position containing-block heuristic, passes
it via that hatch). Tests mock `@floating-ui/dom` (jsdom has no layout).

`createMessage(host, opts)` (`message.ts`, SPEC §12.36): one transient message per component, `inline` (in the
component's layout, ✕) or `floating` (`anchor()` + freeze, or `--pinned` by `isPinnedCallback`, tap dismisses); a
string = text, an element = rich; `isDismissible: false` (per show) = no ✕ / no tap; floating `matchWidth` + width capped to the screen (`maxWidth` cap = the `--<prefix>-message-max-width` var); size vars = the tooltip trio; `actions` → `actionCallback` (the component's `runAction`); `announce()`;
`animateOut`. Core ships no message CSS — classes `<prefix>__message…` only. Unit `message.test.ts` (anchor mocked); e2e `message.spec.ts` (placement, flip, matchWidth, screen cap, pinned, dismissal, actions, text vs element).

`createLayer(host, opts)` (`layer.ts`, SPEC §12.29): fixed `div.km-layer` + open shadow root (`LAYER_CSS` in
`@layer km-layer-base` so component rules win, `cssVars` + the host's text look / `dir` (`copyInheritedText`) copied from its computed style +
the component's `css`, `adoptMotionStyles`), `inheritTheme(host, layer)` (restore on destroy / `reconcileTheme`),
`place()` subtracts `getFixedPositionOffsetParent(layer)`'s box. `customStylesOptions` (G2) → an unshared
`createCustomStyles` handle on the layer root (`shouldShareLayers: false` forced; follows the host's main handle +
page writes; `reconcileTheme()` refreshes, `destroy()` destroys). No floating-ui involved. e2e `layer.spec.ts`.

**Ported copy in pure-css.** `@keenmate/pure-css` ships `pureCss.position.anchor()`
(`src/js/position.js`), a port of `anchor.ts` + `containing-block.ts` (from rc15 @
1882e6f) over the same vendored Floating UI 1.8.0. When either file changes (options,
defaults, step order, a fix) — or the pinned `@floating-ui/dom` version moves — add
"pure-css port affected" to the CHANGELOG entry so the change is carried over.
