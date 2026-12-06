/**
 * `createMessage()` — one transient message per component (SPEC §12.36): web-multiselect's floating toast
 * and web-daterangepicker's in-panel alert strip were two drifted copies (text vs HTML strings, different
 * defaults, dismissal, announcement). Core owns how a message BEHAVES; the component owns WHERE it sits
 * (`mode`) and how it LOOKS (all CSS stays the component's, on `<prefix>__message…` classes).
 *
 * - `inline` — appended to `container` (a spot in the component's own layout), a ✕ close button when
 *   `closeButton` is given; stays until hidden unless `autoHideMs`.
 * - `floating` — anchored to `anchor` (`placement`, default `bottom`; flips once, then pins), or pinned by
 *   CSS (`--pinned`) while `isPinnedCallback()` answers true (a phone sheet covering the page); a tap
 *   dismisses it; auto-hides after 3 s by default.
 * - Size: the component's CSS (`--<prefix>-message-width` / `-min-width` / `-max-width`, the tooltip trio);
 *   floating adds `matchWidth` (against the anchor) and a cap to the space on screen. No height option.
 * - `show(…, { isDismissible: false })` — no ✕ / no tap: it leaves only through `hide()`, `autoHideMs` or an action.
 *
 * Content: a string is PLAIN TEXT (escaped); rich content is an `HTMLElement`. Buttons go in `actions`
 * (core `ActionItem`s, labels escaped); a click on one — or on any `[data-action]` inside element content —
 * calls `actionCallback(trigger, event, item)`, where the component runs its `runAction` pipeline (`source:
 * 'message'`), then the message hides (`shouldHideOnAction`, default true). One message at a time: `show()`
 * replaces the current one. Screen readers hear it through `announce()` (assertive for `danger` / `warning`);
 * it leaves through `animateOut` (`--closing`, instant with motion off).
 */
import { anchor } from './anchor.js';
import { findOverlayContainer } from './overlay-container.js';
import { animateOut } from '../dom/animate-out.js';
import { announce } from '../dom/announce.js';
import { renderIcon } from '../dom/render-icon.js';
import { resolveActionItem } from '../actions/resolve.js';
import type { ActionItem } from '../actions/types.js';
import type { AnchorHandle, MatchWidth, Placement } from './types.js';

/** Every message variant — the status roles of the `--base-*` contract (rulebook C-NC-13). */
export const MESSAGE_VARIANTS = ['info', 'success', 'warning', 'danger'] as const;

/** One {@link MESSAGE_VARIANTS} value. */
export type MessageVariant = (typeof MESSAGE_VARIANTS)[number];

export interface MessageShowOptions {
  /** The tone — `<prefix>__message--<variant>`. Default `'info'`. */
  variant?: MessageVariant;
  /** Auto-dismiss after this many ms; `0` keeps it until hidden. Default: 3000 floating, 0 inline. */
  autoHideMs?: number;
  /** Buttons after the text (core action items; `text` / `tooltip` are plain text). */
  actions?: readonly ActionItem<any, any>[] | null;
  /** `floating` only: where the message sits next to the anchor. Default `'bottom'`. */
  placement?: Placement;
  /**
   * The user can dismiss it — inline: the ✕ (when `closeButton` is configured), floating: a tap. `false` = it
   * leaves only through `hide()`, `autoHideMs` or an action (like `openDialog`'s `isDismissible`). Default `true`.
   */
  isDismissible?: boolean;
}

export interface CreateMessageOptions {
  /** The component's class prefix (`'ms'` → `ms__message`, `ms__message--danger`, …). */
  prefix: string;
  /** `inline`: inside `container`, in the layout. `floating`: next to `anchor`, over the page. */
  mode: 'inline' | 'floating';
  /**
   * `inline`: the element the message is appended to (required). `floating`: where the floating element
   * goes — default the host's shadow root, else `findOverlayContainer(anchor)`.
   */
  container?: Element | ShadowRoot | null;
  /** `floating`: the element the message is anchored to (required for `floating`). */
  anchor?: Element | null;
  /**
   * `floating`: size the toast against the anchor — `'min'` at least as wide, `'exact'` as wide, `'max'` at most
   * as wide (`anchor()` `matchWidth`). Default `false` (its own width: `--<prefix>-message-width` / `-min-width` /
   * `-max-width` in the component's CSS). Either way the width is capped to the space on screen
   * (`min(var(--<prefix>-message-max-width, 100vw), available)`), so a toast never runs off the viewport. The
   * max-width var must be a length there (`100vw` = no limit of its own): `none` makes the `min()` invalid.
   */
  matchWidth?: MatchWidth;
  /** `floating`: true → pinned by the component's CSS (`--pinned`) instead of anchored. Asked at each show. */
  isPinnedCallback?(): boolean;
  /** `inline`: render a ✕ close button (`<prefix>__message-close`). Label + icon markup asked at each show. */
  closeButton?: { getLabelCallback(): string; getIconCallback?(): string } | null;
  /** The context the action items' `get*Callback`s get (`resolveActionItem`). Default `{}`. */
  getActionContextCallback?(): unknown;
  /**
   * A click on an action button / a `[data-action]` element inside the message: run the component's action
   * pipeline (`source: 'message'`). `item` = the {@link MessageShowOptions.actions} entry, `null` for content.
   */
  actionCallback?(trigger: HTMLElement, event: MouseEvent, item: ActionItem<any, any> | null): void;
  /** Hide the message after an action ran. Default `true`. */
  shouldHideOnAction?: boolean;
}

export interface MessageHandle {
  /** Show `content` (a string = plain text, an element = rich content), replacing the current message. */
  show(content: string | HTMLElement, options?: MessageShowOptions): void;
  /** Hide the current message (animated out). Idempotent. */
  hide(): void;
  /** A message is shown (not counting one animating out). */
  readonly isShown: boolean;
  /** The message element while shown, else `null`. */
  readonly element: HTMLElement | null;
  /** Hide at once (no animation) and stop. The handle can still `show()` again. */
  destroy(): void;
}

/** Create the message surface of one component; see the module notes. */
export function createMessage(host: HTMLElement, options: CreateMessageOptions): MessageHandle {
  const { prefix, mode } = options;
  const cls = (suffix = '') => `${prefix}__message${suffix}`;
  let current: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let anchored: AnchorHandle | null = null;
  let frame = 0;

  const stop = () => {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    anchored?.destroy();
    anchored = null;
  };

  const hide = (isAnimated = true) => {
    stop();
    const el = current;
    if (!el) return;
    current = null;
    if (isAnimated) animateOut(el, { className: cls('--closing'), afterExitCallback: () => el.remove() });
    else el.remove();
  };

  const renderAction = (item: ActionItem<any, any>): HTMLButtonElement | null => {
    const resolved = resolveActionItem(item, options.getActionContextCallback?.() ?? {}, {}, host);
    if (!resolved.isVisible) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = [cls('-action'), resolved.isDanger ? cls('-action--danger') : '', resolved.cssClass].filter(Boolean).join(' ');
    button.dataset.action = resolved.action;
    if (resolved.id !== undefined) button.dataset.id = resolved.id;
    button.disabled = resolved.isDisabled;
    if (resolved.tooltip) button.title = resolved.tooltip;
    const icon = renderIcon(resolved.icon, { prefix, host });
    if (icon) button.insertAdjacentHTML('beforeend', icon);
    if (resolved.text) button.append(resolved.text);
    if (!resolved.text && resolved.tooltip) button.setAttribute('aria-label', resolved.tooltip);
    return button;
  };

  const show = (content: string | HTMLElement, opts: MessageShowOptions = {}) => {
    hide(false);
    const variant = opts.variant ?? 'info';
    const el = document.createElement('div');
    el.className = `${cls()} ${cls(`--${variant}`)}`;

    const text = document.createElement('span');
    text.className = cls('-text');
    if (typeof content === 'string') text.textContent = content;
    else text.append(content);
    el.append(text);

    const items = new Map<HTMLElement, ActionItem<any, any>>();
    const buttons = (opts.actions ?? []).flatMap((item) => {
      const button = item ? renderAction(item) : null;
      if (button) items.set(button, item);
      return button ? [button] : [];
    });
    if (buttons.length) {
      const bar = document.createElement('span');
      bar.className = cls('-actions');
      bar.append(...buttons);
      el.append(bar);
    }

    const isPinned = mode === 'floating' && !!options.isPinnedCallback?.();
    const isDismissible = opts.isDismissible ?? true;
    if (mode === 'inline' && options.closeButton && isDismissible) {
      const close = document.createElement('button');
      close.type = 'button';
      close.className = cls('-close');
      close.setAttribute('aria-label', options.closeButton.getLabelCallback());
      close.innerHTML = options.closeButton.getIconCallback?.() ?? '';
      close.addEventListener('click', () => hide());
      el.append(close);
    }

    el.addEventListener('click', (event) => {
      const trigger = (event.target as Element | null)?.closest?.('[data-action]') as HTMLElement | null;
      if (trigger && el.contains(trigger) && !(trigger as HTMLButtonElement).disabled) {
        options.actionCallback?.(trigger, event, items.get(trigger) ?? null);
        if (options.shouldHideOnAction !== false) hide();
        return;
      }
      if (mode === 'floating' && isDismissible) hide();
    });

    if (mode === 'inline') {
      if (!options.container) return;
      options.container.append(el);
      el.classList.add(cls('--visible'));
    } else {
      const root = host.getRootNode();
      const container = options.container ?? (root instanceof ShadowRoot ? root : findOverlayContainer(options.anchor ?? host));
      container.append(el);
      if (isPinned) el.classList.add(cls('--pinned'));
      else if (options.anchor) {
        anchored = anchor(el, options.anchor, {
          strategy: 'fixed',
          placement: opts.placement ?? 'bottom',
          offset: 8,
          shift: 8,
          // Flip once to a side that fits, then pin: a placement with no stable fit would oscillate.
          lockPlacement: 'freeze',
          matchWidth: options.matchWidth ?? false,
          // Never wider than the screen allows; the component's max-width var stays the author limit.
          maxWidth: { padding: 8, cap: `var(--${prefix}-message-max-width, 100vw)` },
        });
      }
      // Next frame: the element is in the DOM and placed, so the opacity transition runs.
      frame = requestAnimationFrame(() => { frame = 0; el.classList.add(cls('--visible')); });
    }
    current = el;

    const spoken = el.querySelector(`.${cls('-text')}`)?.textContent?.trim() ?? '';
    if (spoken) announce(spoken, { politeness: variant === 'danger' || variant === 'warning' ? 'assertive' : 'polite' });

    const duration = opts.autoHideMs ?? (mode === 'floating' ? 3000 : 0);
    if (duration > 0) timer = setTimeout(() => hide(), duration);
  };

  return {
    show,
    hide: () => hide(),
    get isShown() { return current !== null; },
    get element() { return current; },
    destroy: () => hide(false),
  };
}
