/**
 * `<core-demo-msg-picker>` — a tiny "pick at most N" component for the MS04 demo: the way a real component
 * (web-multiselect) wires `createMessage()` together with the rest of core:
 *
 * - a selection over the limit goes through `beforeSelectCallback` first (`runBeforeCallbackEager`; the
 *   callback gets `ctx.controller.showMessage()` and may return `false` = veto); without a veto the component's
 *   own limit rule shows its built-in message;
 * - the built-in message is translated (`/locale` `createLabels`: `labels` input → `translateCallback` →
 *   `window.components.locale.labels` → English) and carries two actions that run through `runAction`
 *   (`beforeActionCallback` → built-in → the `action` event, `source: 'message'`);
 * - the message mode / placement / width are inputs, so `responsive` rules can switch them: a floating toast
 *   under the list while the element is wide, an inline strip inside it while it's narrow.
 *
 * Demo-only — not part of the published package (`files` ships `dist/` only).
 */
import {
  adoptStyles,
  BlissElement,
  define,
  runBeforeCallbackEager,
  toEnum,
  toFunction,
  toInt,
  toObject,
  toText,
} from './src/index.js';
import { readActionDataset, runAction } from './src/actions/index.js';
import type { ActionEventDetail, ActionItem, ActionSource } from './src/actions/index.js';
import type { EventDef, InputDef } from './src/index.js';
import { createLabels, isLabels } from './src/locale/index.js';
import { createMessage, PLACEMENTS } from './src/positioning/index.js';
import type { MessageHandle, MessageShowOptions, MessageVariant, Placement } from './src/positioning/index.js';

const DEFAULT_LABELS = {
  'labels.selectedCount': '{ctx.count} of {ctx.max} selected',
  'messages.maxSelected': 'You can select at most {ctx.max} items.',
  'buttons.clearSelection': 'Clear selection',
  'buttons.replaceLast': 'Replace “{ctx.last}”',
  'ariaLabels.close': 'Close',
};
type DemoLabels = typeof DEFAULT_LABELS;

const FRUITS = ['Apple', 'Banana', 'Cherry', 'Date', 'Elderberry', 'Fig'];
const MATCH_WIDTHS = ['none', 'min', 'exact', 'max'] as const;

const STYLES = `
  :host { display: block; position: relative;
    --cdm-message-width: auto; --cdm-message-min-width: 0; --cdm-message-max-width: 40rem; }
  .cdm { border: 1px solid var(--kmwc-border-color, GrayText); border-radius: var(--kmwc-radius-md, 10px);
    padding: .7rem .8rem; background: var(--kmwc-main-bg, Canvas); color: var(--kmwc-text-color-1, CanvasText); display: grid; gap: .5rem; }
  .cdm-list { display: flex; flex-wrap: wrap; gap: .35rem; }
  .cdm-option { font: inherit; font-size: .85rem; padding: .3rem .65rem; border-radius: 999px; cursor: pointer;
    border: 1px solid var(--kmwc-border-color, GrayText); background: var(--kmwc-main-bg, Canvas); color: inherit; }
  .cdm-option[aria-pressed="true"] { background: var(--kmwc-accent-color, #1c7ed6); border-color: var(--kmwc-accent-color, #1c7ed6); color: var(--kmwc-main-bg, #fff); }
  .cdm-count { font-size: .8rem; color: var(--kmwc-text-color-2, GrayText); }
  .cdm-mode { font: .75rem var(--kmwc-mono-font-family, ui-monospace, monospace); color: var(--kmwc-text-color-3, GrayText); }

  .cdm__message { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; box-sizing: border-box;
    width: var(--cdm-message-width); min-width: var(--cdm-message-min-width); max-width: var(--cdm-message-max-width);
    padding: .5rem .75rem; border-radius: var(--kmwc-radius-md, 8px); font-size: .85rem;
    border: 1px solid var(--cdm-tone); background: color-mix(in srgb, var(--cdm-tone) 12%, var(--kmwc-main-bg, Canvas));
    color: var(--kmwc-text-color-1, CanvasText); --cdm-tone: var(--base-info-color, #1c7ed6); }
  .cdm__message--success { --cdm-tone: var(--base-success-color, #2f9e44); }
  .cdm__message--warning { --cdm-tone: var(--base-warning-color, #f08c00); }
  .cdm__message--danger  { --cdm-tone: var(--base-danger-color, #e03131); }
  .cdm__message-text { flex: 1 1 10rem; }
  .cdm__message-actions { display: flex; flex-wrap: wrap; gap: .35rem; }
  .cdm__message-action, .cdm__message-close { font: inherit; font-size: .8rem; padding: .2rem .6rem; cursor: pointer; white-space: nowrap;
    border-radius: 6px; border: 1px solid var(--cdm-tone); background: var(--kmwc-main-bg, Canvas); color: inherit; }
  .cdm__message-close { border: none; background: none; font-size: 1rem; padding: 0 .25rem; }
  /* floating: in the shadow root, positioned by anchor(); fades in on --visible */
  .cdm-layer .cdm__message { z-index: 1000; box-shadow: 0 8px 24px var(--kmwc-shadow-color, rgba(0,0,0,.2)); opacity: 0; transition: opacity .15s ease; }
  .cdm-layer .cdm__message--visible { opacity: 1; }
  .cdm__message--closing { animation: cdm-out .15s ease forwards; }
  @keyframes cdm-out { to { opacity: 0; } }
`;

type PickerConfig = {
  maxSelectedCount: number;
  messageMode: 'floating' | 'inline';
  messagePlacement: Placement;
  messageMatchWidth: (typeof MATCH_WIDTHS)[number];
  messageAutoHideMs: number | null;
  labels: Partial<DemoLabels> | null;
  locale: string | null;
  translateCallback: unknown;
  beforeSelectCallback: ((ctx: BeforeSelectContext) => unknown) | null;
  beforeActionCallback: ((detail: PickerActionDetail) => unknown) | null;
};

export interface PickerController {
  showMessage(content: string | HTMLElement, options?: MessageShowOptions): void;
  hideMessage(): void;
  readonly isMessageShown: boolean;
  readonly selectedValues: string[];
  clearSelection(): void;
}

export interface BeforeSelectContext {
  value: string;
  selectedValues: string[];
  maxSelectedCount: number;
  /** Selecting `value` would exceed `maxSelectedCount`. */
  isOverLimit: boolean;
}

type PickerActionDetail = ActionEventDetail<{ selectedValues: string[] }, 'clear' | 'replace'>;

type PickerEvents = { action: PickerActionDetail; 'selection-change': { selectedValues: string[] } };

export class MessagePicker extends BlissElement<PickerEvents, PickerController> {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'maxSelectedCount', attribute: 'max-selected-count', converter: toInt({ min: 1, default: 3 }), on: 'update' },
    { configKey: 'messageMode', attribute: 'message-mode', converter: toEnum(['floating', 'inline'] as const, { default: 'floating' }), on: 'update' },
    { configKey: 'messagePlacement', attribute: 'message-placement', converter: toEnum(PLACEMENTS, { default: 'bottom-start' }), on: 'update' },
    { configKey: 'messageMatchWidth', attribute: 'message-match-width', converter: toEnum(MATCH_WIDTHS, { default: 'none' }), on: 'update' },
    { configKey: 'messageAutoHideMs', attribute: 'message-auto-hide-ms', converter: toInt({ min: 0, isNullable: true }), on: 'update' },
    { configKey: 'labels', attribute: 'labels', converter: toObject({ validate: isLabels }), on: 'update' },
    { configKey: 'locale', attribute: 'locale', converter: toText({ isNullable: true }), on: 'update' },
    { configKey: 'translateCallback', converter: toFunction(), on: 'update' },
    { configKey: 'beforeSelectCallback', converter: toFunction(), on: 'none' },
    { configKey: 'beforeActionCallback', converter: toFunction(), on: 'none' },
  ];

  protected static override events: readonly (string | EventDef)[] = ['action', 'selection-change'];

  #selected: string[] = [];
  #pending: string | null = null;
  #message: MessageHandle | null = null;
  #labels = createLabels(this, DEFAULT_LABELS, () => this.#config.labels, { tag: 'core-demo-msg-picker', getLocale: () => this.#config.locale });

  get #config(): PickerConfig {
    return this.config as unknown as PickerConfig;
  }

  get selectedValues(): string[] {
    return [...this.#selected];
  }

  protected override createController(): PickerController {
    const el = this;
    return {
      showMessage: (content, options) => el.showMessage(content, options),
      hideMessage: () => el.hideMessage(),
      get isMessageShown() { return el.#message?.isShown ?? false; },
      get selectedValues() { return el.selectedValues; },
      clearSelection: () => el.#setSelected([]),
    };
  }

  /** Show a message the way the component's own does (mode / placement / width from the inputs). */
  showMessage(content: string | HTMLElement, options: MessageShowOptions = {}): void {
    this.flush();
    const autoHideMs = this.#config.messageAutoHideMs;
    this.#message?.show(content, {
      placement: this.#config.messagePlacement,
      ...(autoHideMs !== null ? { autoHideMs } : {}),
      ...options,
    });
  }

  hideMessage(): void {
    this.#message?.hide();
  }

  // ── selection ────────────────────────────────────────────────────────────
  #toggle(value: string): void {
    if (this.#selected.includes(value)) {
      this.#setSelected(this.#selected.filter((v) => v !== value));
      return;
    }
    const max = this.#config.maxSelectedCount;
    const ctx = this.withContext({
      value,
      selectedValues: this.selectedValues,
      maxSelectedCount: max,
      isOverLimit: this.#selected.length >= max,
    });
    const apply = (result: Exclude<ReturnType<typeof runBeforeCallbackEager>, Promise<unknown>>): void => {
      if (result.isRejected) return; // vetoed — the callback showed its own message (or none)
      if (ctx.isOverLimit) {
        this.#pending = value;
        this.#showLimitMessage();
        return;
      }
      this.#setSelected([...this.#selected, value]);
    };
    const result = runBeforeCallbackEager(this.#config.beforeSelectCallback, ctx, 'beforeSelectCallback', this);
    if (result instanceof Promise) void result.then(apply);
    else apply(result);
  }

  /** The built-in limit message: translated text + two actions (through runAction, source 'message'). */
  #showLimitMessage(): void {
    const max = this.#config.maxSelectedCount;
    const last = this.#selected[this.#selected.length - 1] ?? '';
    const actions: ActionItem[] = [
      { action: 'replace', text: this.#labels.text('buttons.replaceLast', { ctx: { last } }) },
      { action: 'clear', text: this.#labels.text('buttons.clearSelection') },
    ];
    this.showMessage(this.#labels.text('messages.maxSelected', { ctx: { max } }), { variant: 'warning' as MessageVariant, actions });
  }

  #setSelected(values: string[]): void {
    this.#selected = values;
    this.#render();
    this.emit('selection-change', { selectedValues: this.selectedValues });
  }

  async #runMessageAction(trigger: HTMLElement, sourceEvent: Event, item: ActionItem | null): Promise<void> {
    const action = (item?.action ?? trigger.dataset.action ?? 'custom') as PickerActionDetail['action'];
    const detail = this.withContext({
      selectedValues: this.selectedValues,
      action,
      id: item?.id ?? trigger.dataset.id,
      item: item ?? { action, id: trigger.dataset.id },
      source: 'message' as ActionSource,
      sourceEvent,
      triggerElement: trigger,
      dataset: readActionDataset(trigger),
    }) as unknown as PickerActionDetail;
    await runAction({
      detail,
      beforeActionCallback: this.#config.beforeActionCallback,
      runBuiltIn: (d: PickerActionDetail) => {
        if (d.action === 'clear') this.#setSelected([]);
        if (d.action === 'replace' && this.#pending) this.#setSelected([...this.#selected.slice(0, -1), this.#pending]);
        this.#pending = null;
      },
      dispatchAction: (d: PickerActionDetail) => this.emit('action', d),
    });
  }

  // ── rendering ────────────────────────────────────────────────────────────
  #root(): ShadowRoot {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    if (!root.firstChild) {
      adoptStyles(root, STYLES);
      root.innerHTML = `<div class="cdm"><div class="cdm-list" role="group"></div>
        <div class="cdm-count"></div><div class="cdm-inline"></div><div class="cdm-mode"></div></div><div class="cdm-layer"></div>`;
      root.querySelector('.cdm-list')!.addEventListener('click', (e) => {
        const option = (e.target as Element).closest<HTMLElement>('.cdm-option');
        if (option) this.#toggle(option.dataset.value!);
      });
    }
    return root;
  }

  /** (Re)create the message surface: mode / matchWidth are createMessage options. */
  #buildMessage(): void {
    this.#message?.destroy();
    const root = this.#root();
    const { messageMode, messageMatchWidth } = this.#config;
    this.#message = createMessage(this, {
      prefix: 'cdm',
      mode: messageMode,
      container: root.querySelector(messageMode === 'inline' ? '.cdm-inline' : '.cdm-layer'),
      anchor: root.querySelector('.cdm-list'),
      matchWidth: messageMatchWidth === 'none' ? false : messageMatchWidth,
      closeButton: { getLabelCallback: () => this.#labels.text('ariaLabels.close'), getIconCallback: () => '✕' },
      actionCallback: (trigger, event, item) => void this.#runMessageAction(trigger, event, item),
    });
  }

  #render(): void {
    const root = this.#root();
    const list = root.querySelector('.cdm-list')!;
    list.innerHTML = '';
    for (const fruit of FRUITS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cdm-option';
      button.dataset.value = fruit;
      button.textContent = fruit;
      button.setAttribute('aria-pressed', String(this.#selected.includes(fruit)));
      list.append(button);
    }
    root.querySelector('.cdm-count')!.textContent = this.#labels.text('labels.selectedCount', {
      ctx: { count: this.#selected.length, max: this.#config.maxSelectedCount },
    });
    const c = this.#config;
    root.querySelector('.cdm-mode')!.textContent =
      `message-mode: ${c.messageMode} · placement: ${c.messagePlacement} · match-width: ${c.messageMatchWidth}`;
  }

  protected override reinit(): void {
    this.#buildMessage();
    this.#render();
  }

  protected override update(partial: Partial<PickerConfig>): void {
    if ('messageMode' in partial || 'messageMatchWidth' in partial) this.#buildMessage();
    this.#render();
  }

  protected override localeChanged(): void {
    this.#render();
  }

  protected override destroyCallback(): void {
    this.#message?.destroy();
  }
}

define('core-demo-msg-picker', MessagePicker as unknown as CustomElementConstructor);
