/**
 * Fixture element for test/lifecycle.html (e2e/lifecycle.spec.ts).
 *
 * `<fx-lifecycle>` records every lifecycle hook as a call (the devkit's createCallRecorder →
 * `window.fixture.calls`, named after the hook; args: the element's id, then a detail):
 *   - `reinit()`  — rebuilds the shadow DOM (a transient `.lc-text` input and a
 *                   `.lc-click` counter button start over); `shouldThrowNextReinit`
 *                   (a plain field, not an input) makes the NEXT reinit throw once
 *                   (logged as `reinit() threw`).
 *   - `update(partial)`, `connect()`, `disconnect()`, `removedCallback()` (opted in),
 *     `destroyCallback()`.
 * `makeCard(id, attrs)` creates one wired to the `ready` event (attachEventRecorder, detail
 * `detail.element === el: <bool>`), the `onReady` twin and `whenReady()` (calls `onReady twin` /
 * `whenReady()`) — one timeline with the hooks (getRecordedTimeline).
 *
 * Test-only; independent of the examples-*-card.ts demo elements.
 */
import { BlissElement, define, toEnum, toText } from '../src/index.js';
import type { InputDef } from '../src/index.js';
import { attachEventRecorder, createCallRecorder } from '@keenmate/web-components-devkit/fixtures';

/** Record one lifecycle hook of `el` as a call named `hook` (args: the element's id, then `detail` when given). */
function recordHook(el: Element, hook: string, detail?: string): void {
  createCallRecorder(hook)(...(detail !== undefined ? [el.id, detail] : [el.id]));
}

const ACCENTS = ['blue', 'green', 'amber'] as const;

export class FxLifecycle extends BlissElement {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'label', attribute: 'label', converter: toText({ default: 'Lifecycle' }), on: 'reinit' },
    { configKey: 'accent', attribute: 'accent', converter: toEnum(ACCENTS, { default: 'blue' }), on: 'update' },
  ];

  shouldThrowNextReinit = false;
  builds = 0;
  connects = 0;

  protected override reinit(): void {
    const label = this.config.label as string;
    if (this.shouldThrowNextReinit) {
      this.shouldThrowNextReinit = false;
      recordHook(this, 'reinit() threw', `label="${label}"`);
      throw new Error('fixture: reinit() failed');
    }
    this.builds += 1;
    recordHook(this, 'reinit', `label="${label}"`);
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<div class="lc"><span class="lc-label"></span>
      <input class="lc-text" aria-label="transient text"> <button class="lc-click" type="button">clicks: 0</button></div>`;
    shadow.querySelector('.lc-label')!.textContent = label;
    (shadow.querySelector('.lc') as HTMLElement).dataset.accent = this.config.accent as string;
    let clicks = 0;
    const btn = shadow.querySelector('.lc-click') as HTMLButtonElement;
    btn.addEventListener('click', () => {
      clicks += 1;
      btn.textContent = `clicks: ${clicks}`;
    });
  }

  protected override update(partial: Record<string, unknown>): void {
    recordHook(this, 'update', JSON.stringify(partial));
    const box = this.shadowRoot?.querySelector('.lc') as HTMLElement | null;
    if (box && 'accent' in partial) box.dataset.accent = partial.accent as string;
  }

  protected override connect(): void {
    this.connects += 1;
    recordHook(this, 'connect');
  }

  protected override disconnect(): void {
    recordHook(this, 'disconnect');
  }

  protected override removedCallback(): void {
    recordHook(this, 'removedCallback');
  }

  protected override destroyCallback(): void {
    recordHook(this, 'destroyCallback');
  }
}

define('fx-lifecycle', FxLifecycle as unknown as CustomElementConstructor);

type Card = FxLifecycle & Record<string, any>;

/** Every card made by {@link makeCard}, by id — so a spec can reach a detached one. */
export const cards = new Map<string, Card>();

/** Create an `<fx-lifecycle>` wired to the ready event, the onReady twin and whenReady(). */
export function makeCard(id: string, attrs: Record<string, string> = {}): Card {
  const el = document.createElement('fx-lifecycle') as Card;
  el.id = id;
  cards.set(id, el);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  attachEventRecorder(el, ['ready'], { mapDetail: (detail) => `detail.element === el: ${detail?.element === el}` });
  el.onReady = createCallRecorder('onReady twin', undefined, { mapArgs: () => [el.id] });
  void el.whenReady().then(() => recordHook(el, 'whenReady()'));
  return el;
}
