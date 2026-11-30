import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlissElement } from './bliss-element.js';
import { define } from './define.js';
import { toBool } from '../inputs/converters.js';
import {
  captureConsole,
  cleanup,
  mount,
  resetPageState,
  stubElementInternals,
  type ElementInternalsStub,
} from '../testing/index.js';

class FormatField extends BlissElement {
  static formAssociated = true;
  fail(error: unknown | null, message?: string, anchor?: HTMLElement): void {
    this.setFormatError(error, message, anchor);
  }
  flag(flag: keyof ValidityStateFlags, message: string | null): void {
    this.setValidityFlag(flag, message);
  }
}
define('format-field-element', FormatField as unknown as CustomElementConstructor);

class PlainField extends BlissElement {
  fail(error: unknown | null, message?: string): void {
    this.setFormatError(error, message);
  }
}
define('plain-field-element', PlainField as unknown as CustomElementConstructor);

function make(): { el: FormatField; internals: ElementInternalsStub } {
  const el = new FormatField();
  return { el, internals: stubElementInternals(el) };
}

afterEach(() => {
  cleanup();
  resetPageState();
});

describe('form validity API (SPEC §6.6)', () => {
  it('reads validity / validationMessage / willValidate through internals', () => {
    const { el } = make();
    expect(el.validity?.valid).toBe(true);
    expect(el.validationMessage).toBe('');
    expect(el.willValidate).toBe(true);
    expect(el.checkValidity()).toBe(true);
    expect(el.reportValidity()).toBe(true);
  });

  it('setFormatError(error, message) marks the host invalid; null clears it', () => {
    const { el, internals } = make();
    const onInvalid = vi.fn();
    el.addEventListener('invalid', onInvalid);

    el.fail(new Error('boom'), 'The value could not be formatted.');
    expect(internals.validityCalls.at(-1)).toEqual([{ customError: true }, 'The value could not be formatted.']);
    expect(el.validity?.valid).toBe(false);
    expect(el.validity?.customError).toBe(true);
    expect(el.validationMessage).toBe('The value could not be formatted.');
    expect(el.checkValidity()).toBe(false);
    expect(el.reportValidity()).toBe(false);
    expect(onInvalid).toHaveBeenCalledTimes(2);

    el.fail(null);
    expect(internals.validityCalls.at(-1)).toEqual([{}]);
    expect(el.validity?.valid).toBe(true);
    expect(el.validationMessage).toBe('');
    expect(el.checkValidity()).toBe(true);
  });

  it('falls back to the error message, a string error, then a generic message', () => {
    const { el } = make();
    el.fail(new Error('bad date'));
    expect(el.validationMessage).toBe('bad date');
    el.fail('nope');
    expect(el.validationMessage).toBe('nope');
    el.fail({ code: 1 });
    expect(el.validationMessage).toBe('The value is invalid.');
  });

  it('passes an anchor through; a rejected anchor is dropped with a warning', () => {
    const { el, internals } = make();
    const inside = document.createElement('input');
    el.appendChild(inside);
    el.fail(new Error('x'), 'msg', inside);
    expect(internals.validityCalls.at(-1)).toEqual([{ customError: true }, 'msg', inside]);

    const log = captureConsole(['warn']);
    const outside = document.createElement('input');
    el.fail(new Error('x'), 'msg', outside);
    expect(internals.validityCalls.at(-1)).toEqual([{ customError: true }, 'msg']);
    expect(el.validity?.customError).toBe(true);
    expect(log.lines('warn').length).toBeGreaterThan(0);
  });

  it('is inert on a non-form-associated class (no attachInternals, no-constraint answers)', () => {
    const el = new PlainField();
    const internals = stubElementInternals(el);
    el.fail(new Error('x'), 'msg');
    expect(el.validity).toBeUndefined();
    expect(el.validationMessage).toBe('');
    expect(el.willValidate).toBe(false);
    expect(el.checkValidity()).toBe(true);
    expect(el.reportValidity()).toBe(true);
    expect(internals.attachCount).toBe(0);
  });

  it('degrades when attachInternals is unavailable (SSR / older jsdom)', () => {
    const el = new FormatField();
    Object.defineProperty(el, 'attachInternals', { value: undefined, configurable: true });
    expect(() => el.fail(new Error('x'))).not.toThrow();
    expect(el.validity).toBeUndefined();
    expect(el.checkValidity()).toBe(true);
  });

  it('setValidityFlag keeps each flag on its own: clearing one never clears another', () => {
    const { el } = make();
    el.flag('valueMissing', 'Add at least 2 files.');
    expect(el.validity?.valueMissing).toBe(true);
    expect(el.validationMessage).toBe('Add at least 2 files.');
    el.fail(new Error('bad format'));
    expect(el.validity?.customError).toBe(true);
    expect(el.validity?.valueMissing).toBe(true);
    expect(el.validationMessage).toBe('Add at least 2 files.'); // the earliest flag still set
    el.fail(null); // clearing the format error keeps valueMissing
    expect(el.validity?.customError).toBeFalsy();
    expect(el.validity?.valueMissing).toBe(true);
    el.flag('valueMissing', null);
    expect(el.validity?.valid).toBe(true);
    expect(el.validationMessage).toBe('');
  });
});

class RequiredField extends BlissElement {
  static formAssociated = true;
  static override inputs = [
    { configKey: 'isRequired', attribute: 'required', converter: toBool('presence'), default: false, shouldReflect: true, on: 'update' as const },
    { configKey: 'isReadonly', attribute: 'readonly', converter: toBool('presence'), default: false, shouldReflect: true, on: 'update' as const },
    { configKey: 'isDisabled', attribute: 'disabled', converter: toBool('presence'), default: false, shouldReflect: true, on: 'update' as const },
  ];
  value: string[] = [];
  anchor?: HTMLElement;
  setValue(next: string[]): void {
    this.value = next;
    this.refreshRequired();
  }
  protected override isValueEmpty(): boolean {
    return this.value.length === 0;
  }
  protected override getRequiredMessage(): string {
    return 'Pick something.';
  }
  protected override getValidityAnchor(): HTMLElement | undefined {
    return this.anchor;
  }
}
define('required-field-element', RequiredField as unknown as CustomElementConstructor);

class RequiredFlagField extends FormatField {}
define('required-flag-field-element', RequiredFlagField as unknown as CustomElementConstructor);

describe('isRequired → valueMissing (SPEC §6.6)', () => {

  it('required + empty → valueMissing with the component message, aria-required, :state(required); a value clears it', async () => {
    const el = new RequiredField() as RequiredField & Record<string, unknown>;
    const internals = stubElementInternals(el);
    await mount(el, { attrs: { required: true } });
    await el.whenSettled();
    expect(el.validity?.valueMissing).toBe(true);
    expect(el.validationMessage).toBe('Pick something.');
    expect(internals.ariaRequired).toBe('true');
    expect(internals.states.has('required')).toBe(true);
    el.setValue(['a']);
    expect(el.validity?.valid).toBe(true);
    el.setValue([]);
    expect(el.validity?.valueMissing).toBe(true);
  });

  it('toggling isRequired re-evaluates on the flush; not required → valid, no aria-required / state', async () => {
    const el = new RequiredField() as RequiredField & Record<string, unknown>;
    const internals = stubElementInternals(el);
    await mount(el);
    await el.whenSettled();
    expect(el.validity?.valid).toBe(true);
    expect(internals.ariaRequired).toBeNull();
    el.isRequired = true;
    await el.whenSettled();
    expect(el.validity?.valueMissing).toBe(true);
    el.isRequired = false;
    await el.whenSettled();
    expect(el.validity?.valid).toBe(true);
    expect(internals.states.has('required')).toBe(false);
  });

  it('readonly / disabled is never missing (native semantics); the flag returns when it is editable again', async () => {
    const el = new RequiredField() as RequiredField & Record<string, unknown>;
    stubElementInternals(el);
    await mount(el, { attrs: { required: true, readonly: true } });
    await el.whenSettled();
    expect(el.validity?.valid).toBe(true);
    el.isReadonly = false;
    await el.whenSettled();
    expect(el.validity?.valueMissing).toBe(true);
    el.isDisabled = true;
    await el.whenSettled();
    expect(el.validity?.valid).toBe(true);
  });

  it('keeps the other flags (a format error) and passes the anchor', async () => {
    const el = new RequiredField() as RequiredField & Record<string, unknown>;
    const internals = stubElementInternals(el);
    await mount(el, { attrs: { required: true } });
    const anchor = document.createElement('input');
    el.append(anchor);
    el.anchor = anchor;
    el.setValue([]);
    await el.whenSettled();
    expect(internals.validityCalls.at(-1)).toEqual([{ valueMissing: true }, 'Pick something.', anchor]);
    (el as unknown as { setFormatError(e: unknown): void }).setFormatError.call(el, new Error('bad'));
    el.setValue(['a']);
    expect(el.validity?.customError).toBe(true);
    expect(el.validity?.valueMissing).toBeFalsy();
  });

  it('the anchor (focus target) gets aria-required when its role supports it; cleared when not required / swapped', async () => {
    const el = new RequiredField() as RequiredField & Record<string, unknown>;
    stubElementInternals(el);
    await mount(el, { attrs: { required: true } });
    const input = document.createElement('input');
    const button = document.createElement('button');
    el.append(input, button);
    el.anchor = input;
    el.setValue(['a']); // valid, still required → announced
    expect(input.getAttribute('aria-required')).toBe('true');
    el.isRequired = false;
    await el.whenSettled();
    expect(input.hasAttribute('aria-required')).toBe(false);
    el.isRequired = true;
    await el.whenSettled();
    el.anchor = button; // a button can't be required (ARIA) → the old anchor is cleared, the button untouched
    el.setValue([]);
    expect(input.hasAttribute('aria-required')).toBe(false);
    expect(button.hasAttribute('aria-required')).toBe(false);
  });

  it('a class without an isRequired row never touches valueMissing (its own flag stays)', async () => {
    const el = new RequiredFlagField();
    stubElementInternals(el);
    await mount(el);
    el.flag('valueMissing', 'Mine.');
    el.setAttribute('data-x', '1');
    (el as unknown as { flush(): void }).flush();
    expect(el.validity?.valueMissing).toBe(true);
    expect(el.validationMessage).toBe('Mine.');
  });
});
