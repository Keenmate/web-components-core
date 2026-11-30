/**
 * Minimal BlissElements for test/forms.html (e2e/forms.spec.ts — SPEC §6.4 / §6.6).
 *
 *   - <fx-field>  form-associated quantity field. Submits through a LIGHT-DOM hidden
 *                 <input name> (Keenmate convention; never setFormValue). A value that
 *                 isn't a whole number → setFormatError(err, undefined, inner input) and
 *                 the hidden input submits ''. Its own formResetCallback (core has none)
 *                 returns to the `value` attribute. Its `disabledChanged` / `formResetCallback`
 *                 calls are recorded (createCallRecorder → window.fixture.calls; args: the
 *                 field's id, then the flag / the value reset to).
 *                 Its validity anchor is the inner input (core names it after the host's label).
 *   - <fx-pick>   form-associated, its validity anchor a <button> (a label click ACTIVATES it);
 *                 button clicks are recorded (`pick`, args: the host id).
 *   - <fx-card>   form-associated drop-card shape: the validity anchor is a <div> holding a file input named by its
 *                 own `aria-labelledby` (the prompt); `refill()` re-renders the card (a new input) and sets
 *                 `valueMissing` on the new anchor — the old one is detached.
 *   - <fx-plain>  a BlissElement WITHOUT formAssociated (the "no constraint" answers).
 */
import { BlissElement, define, toBool, toText } from '../src/index.js';
import type { InputDef } from '../src/index.js';
import { createCallRecorder } from '@keenmate/web-components-devkit/fixtures';

const recordDisabledChanged = createCallRecorder('disabledChanged');
const recordFormReset = createCallRecorder('formResetCallback');
const recordPick = createCallRecorder('pick');

export class FxField extends BlissElement {
  static formAssociated = true;

  protected static override inputs: readonly InputDef[] = [
    { configKey: 'name', attribute: 'name', converter: toText({ default: '' }), on: 'reinit' },
    // Not reflected: like a native input, the `value` ATTRIBUTE is the reset default.
    { configKey: 'value', attribute: 'value', converter: toText({ default: '' }) },
    { configKey: 'isDisabled', attribute: 'disabled', converter: toBool('presence'), default: false, shouldReflect: true },
  ];

  declare value: string;
  declare isDisabled: boolean;

  inner?: HTMLInputElement;
  hiddenInput?: HTMLInputElement;

  /** Test access to the protected disabled state. */
  get disabledState(): { isFormDisabled: boolean; isEffectivelyDisabled: boolean } {
    return { isFormDisabled: this.isFormDisabled, isEffectivelyDisabled: this.isEffectivelyDisabled };
  }

  /** Test access to the protected setFormatError(). */
  testSetFormatError(error: unknown, message?: string, anchor?: 'inner' | 'foreign'): void {
    const target = anchor === 'inner' ? this.inner : anchor === 'foreign' ? document.body : undefined;
    this.setFormatError(error, message, target);
  }

  protected override reinit(): void {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML = '<input class="inner" inputmode="numeric" size="8">';
    this.inner = root.querySelector('.inner') as HTMLInputElement;
    this.inner.value = this.config.value as string;
    this.inner.addEventListener('input', () => {
      this.value = this.inner!.value;
      this.flush();
      this.dispatchEvent(new Event('change', { bubbles: true }));
    });
    if (!this.hiddenInput) {
      this.hiddenInput = document.createElement('input');
      this.hiddenInput.type = 'hidden';
      this.append(this.hiddenInput);
    }
    this.hiddenInput.name = this.config.name as string;
    // A host associated by form="id" lives outside the <form>: its light-DOM child must point there too.
    const formAttr = this.getAttribute('form');
    if (formAttr) this.hiddenInput.setAttribute('form', formAttr);
    else this.hiddenInput.removeAttribute('form');
    this.#applyDisabled(this.isEffectivelyDisabled);
    this.#produceValue();
  }

  protected override getValidityAnchor(): HTMLElement | undefined {
    return this.inner;
  }

  protected override update(partial: Record<string, unknown>): void {
    // isDisabled arrives here too — ignored: disabledChanged() applies it (SPEC §6.4).
    if ('value' in partial) {
      if (this.inner && this.inner.value !== partial.value) this.inner.value = partial.value as string;
      this.#produceValue();
    }
  }

  protected override disabledChanged(isDisabled: boolean): void {
    this.#applyDisabled(isDisabled);
    recordDisabledChanged(this.id, isDisabled);
  }

  formResetCallback(): void {
    this.value = this.getAttribute('value') ?? '';
    this.flush();
    recordFormReset(this.id, this.value);
  }

  #applyDisabled(isDisabled: boolean): void {
    if (this.inner) this.inner.disabled = isDisabled;
    // The host's own `disabled` doesn't disable a light-DOM input — do it here.
    if (this.hiddenInput) this.hiddenInput.disabled = isDisabled;
  }

  #produceValue(): void {
    const raw = (this.config.value as string).trim();
    if (raw === '' || /^-?\d+$/.test(raw)) {
      if (this.hiddenInput) this.hiddenInput.value = raw === '' ? '' : String(Number(raw));
      this.setFormatError(null);
      return;
    }
    if (this.hiddenInput) this.hiddenInput.value = '';
    this.setFormatError(new Error(`"${raw}" is not a whole number`), undefined, this.inner);
  }
}

export class FxPick extends BlissElement {
  static formAssociated = true;

  protected static override inputs: readonly InputDef[] = [
    { configKey: 'isDisabled', attribute: 'disabled', converter: toBool('presence'), default: false, shouldReflect: true },
  ];

  button?: HTMLButtonElement;

  protected override reinit(): void {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML = '<button type="button" class="pick" aria-label="Choose files">Choose…</button>';
    this.button = root.querySelector('.pick') as HTMLButtonElement;
    this.button.addEventListener('click', () => recordPick(this.id));
  }

  protected override getValidityAnchor(): HTMLElement | undefined {
    return this.button;
  }
}

/** <fx-own-name>: renders the inner input's name itself (default "Own default") through the labelChanged() hook. */
export class FxOwnName extends FxField {
  protected override reinit(): void {
    super.reinit();
    this.inner!.setAttribute('aria-label', this.getHostLabel() ?? 'Own default');
  }

  protected override labelChanged(label: string | null): void {
    this.inner?.setAttribute('aria-label', label ?? 'Own default');
  }
}

export class FxCard extends BlissElement {
  static formAssociated = true;

  protected static override inputs: readonly InputDef[] = [
    { configKey: 'isDisabled', attribute: 'disabled', converter: toBool('presence'), default: false, shouldReflect: true },
  ];

  card?: HTMLDivElement;

  protected override reinit(): void {
    this.#render();
  }

  /**
   * `valueMissing` set against the card, then a value change re-renders it (the stored anchor is detached) and
   * another flag changes — core replays `valueMissing` with the current anchor.
   */
  refill(): void {
    this.setValidityFlag('valueMissing', 'Add a file', this.card);
    this.#render();
    this.setValidityFlag('rangeOverflow', null);
  }

  #render(): void {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.innerHTML =
      '<div class="card"><span id="prompt">Drop files here</span><input type="file" class="inner" aria-labelledby="prompt"></div>';
    this.card = root.querySelector('.card') as HTMLDivElement;
  }

  protected override getValidityAnchor(): HTMLElement | undefined {
    return this.card;
  }
}

export class FxPlain extends BlissElement {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'label', attribute: 'label', converter: toText({ default: 'plain' }), on: 'reinit' },
  ];
}

define('fx-field', FxField as unknown as CustomElementConstructor);
define('fx-pick', FxPick as unknown as CustomElementConstructor);
define('fx-own-name', FxOwnName as unknown as CustomElementConstructor);
define('fx-card', FxCard as unknown as CustomElementConstructor);
define('fx-plain', FxPlain as unknown as CustomElementConstructor);
