import { afterEach, describe, expect, it } from 'vitest';
import { BlissElement } from './bliss-element.js';
import { define } from './define.js';
import { toBool, toCustom, toEnum, toInt, toText } from '../inputs/converters.js';
import type { Converter, InputDef } from '../inputs/types.js';
import { captureConsole, cleanup, mount, resetPageState } from '../testing/index.js';

/** A legacy converter that never calls reportInvalid: its fallback applies silently. */
const legacyInt: Converter<number> = {
  fromAttribute: (raw) => (raw !== null && /^\d+$/.test(raw) ? Number(raw) : 3),
  validate: (v): v is number => typeof v === 'number',
};

class InvalidElement extends BlissElement {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'pageSize', attribute: 'page-size', converter: toInt({ min: 1, default: 10 }) },
    { configKey: 'size', attribute: 'size', converter: toEnum(['sm', 'lg'], { default: 'sm' }), shouldReflect: true },
    { configKey: 'isDisabled', attribute: 'is-disabled', converter: toBool('presence'), default: false },
    { configKey: 'isStriped', attribute: 'is-striped', converter: toBool('default-true'), default: true },
    { configKey: 'label', attribute: 'label', converter: toText() },
    { configKey: 'legacy', attribute: 'legacy', converter: legacyInt },
    {
      configKey: 'weekStart',
      attribute: 'week-start',
      converter: toCustom<number | 'auto'>((raw, reportInvalid) => {
        if (raw === null || raw === 'auto') return 'auto';
        const n = Number(raw);
        if (Number.isInteger(n) && n >= 0 && n <= 6) return n;
        reportInvalid?.('expected auto | 0..6');
        return 'auto';
      }),
      default: 'auto',
    },
    {
      configKey: 'explodes',
      attribute: 'explodes',
      converter: {
        fromAttribute: (raw) => {
          if (raw === 'boom') throw new Error('boom');
          return raw ?? 'x';
        },
      },
      default: 'x',
    },
  ];
  reinits = 0;
  updates: Array<Record<string, unknown>> = [];
  protected override reinit(): void {
    this.reinits++;
  }
  protected override update(partial: Record<string, unknown>): void {
    this.updates.push(partial);
  }
}
define('invalid-element', InvalidElement as unknown as CustomElementConstructor);

type Host = InvalidElement & Record<string, unknown>;

describe('invalid attribute values', () => {
  afterEach(() => {
    cleanup();
    resetPageState();
  });

  it('in markup: warns with the reason and uses the default (the value before any valid one)', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element page-size="abc" size="huge"></invalid-element>');
    expect(el.pageSize).toBe(10);
    expect(el.size).toBe('sm');
    expect(warn.lines()).toEqual([
      // No logging bundle registered for this tag → core's CORE bundle, tag kept in the instance part.
      expect.stringMatching(/^\[CORE:ELEMENT\] invalid-element#\d+ rejected invalid value for attribute page-size="abc" \(expected an integer\); keeping previous value$/),
      expect.stringMatching(/^\[CORE:ELEMENT\] invalid-element#\d+ rejected invalid value for attribute size="huge" \(expected one of sm \| lg\); keeping previous value$/),
    ]);
  });

  it('at runtime: keeps the current value and triggers no update', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element page-size="25"></invalid-element>');
    await el.whenSettled();
    el.updates = [];
    el.setAttribute('page-size', 'abc');
    el.setAttribute('page-size', '0'); // out of range
    expect(el.pageSize).toBe(25);
    await el.whenSettled();
    expect(el.updates).toEqual([]);
    expect(warn.lines()).toEqual([
      expect.stringContaining('page-size="abc" (expected an integer)'),
      expect.stringContaining('page-size="0" (out of range 1..∞)'),
    ]);
  });

  it('removing the attribute still resets to the default, silently', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element page-size="25"></invalid-element>');
    el.removeAttribute('page-size');
    expect(el.pageSize).toBe(10);
    expect(warn.lines()).toEqual([]);
  });

  it('valid edge values never warn', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element page-size="010" is-disabled="false" is-striped label=""></invalid-element>');
    expect(el.pageSize).toBe(10);
    expect(el.isDisabled).toBe(true); // presence: any value means "on"
    expect(el.isStriped).toBe(true);
    expect(el.label).toBe('');
    expect(warn.lines()).toEqual([]);
  });

  it('a value-reading boolean warns on garbage', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element is-striped="false"></invalid-element>');
    el.setAttribute('is-striped', 'maybe');
    expect(el.isStriped).toBe(false);
    expect(warn.lines()[0]).toContain('is-striped="maybe" (expected true | false)');
  });

  it('a reflected input writes its current value back; a non-reflected one keeps the markup', async () => {
    captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element size="lg" page-size="25"></invalid-element>');
    await el.whenSettled();
    el.setAttribute('size', 'huge');
    expect(el.getAttribute('size')).toBe('lg');
    el.setAttribute('page-size', 'abc');
    expect(el.getAttribute('page-size')).toBe('abc');
    expect(el.pageSize).toBe(25);
  });

  it('a reflected input invalid in markup is rewritten at connect', async () => {
    captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element size="huge"></invalid-element>');
    expect(el.getAttribute('size')).toBe('sm');
  });

  it('the write-back does not re-enter (one warning, no loop)', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element size="lg"></invalid-element>');
    await el.whenSettled();
    el.setAttribute('size', 'huge');
    expect(warn.lines()).toHaveLength(1);
  });

  it('a toCustom parser can report invalid values', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element week-start="3"></invalid-element>');
    el.setAttribute('week-start', '9');
    expect(el.weekStart).toBe(3);
    expect(warn.lines()[0]).toContain('week-start="9" (expected auto | 0..6)');
  });

  it('a throwing converter warns and keeps the current value', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element explodes="y"></invalid-element>');
    el.setAttribute('explodes', 'boom');
    expect(el.explodes).toBe('y');
    expect(warn.lines()[0]).toContain('threw parsing attribute explodes="boom"; keeping previous value');
  });

  it('a converter that never reports keeps the old behaviour: its fallback applies silently', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element legacy="7"></invalid-element>');
    el.setAttribute('legacy', 'abc');
    expect(el.legacy).toBe(3);
    expect(warn.lines()).toEqual([]);
  });

  // Review E-09: a throwing validate used to escape the property setter.
  it('a converter whose validate throws: the property write is rejected like an invalid value', async () => {
    const warn = captureConsole(['warn']);
    const el = await mount<Host>('invalid-element');
    const def = (InvalidElement as unknown as { inputs: InputDef[] }).inputs.find((d) => d.configKey === 'explodes')!;
    const original = def.converter!.validate;
    (def.converter as Converter<unknown>).validate = (() => {
      throw new Error('validate boom');
    }) as never;
    try {
      expect(() => (el.explodes = 'z')).not.toThrow();
      expect(el.explodes).toBe('x');
      expect(warn.lines().some((l) => l.includes('rejected invalid value for property "explodes"'))).toBe(true);
    } finally {
      (def.converter as Converter<unknown>).validate = original as never;
    }
  });

  // Review E-01: a write-back during upgrade drains the browser's queued replay of the
  // remaining initial attributes inside the same call; the guard must skip only its own name.
  it('an invalid core attribute first in markup does not swallow the attributes after it', async () => {
    captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element motion="bogus" label="hi" page-size="5"></invalid-element>');
    expect(el.label).toBe('hi');
    expect(el.pageSize).toBe(5);
    expect(el.hasAttribute('motion')).toBe(false); // written back to the kept level (auto)
  });

  it('an invalid reflected input first in markup does not swallow the attributes after it', async () => {
    captureConsole(['warn']);
    const el = await mount<Host>('<invalid-element size="huge" label="hi"></invalid-element>');
    expect(el.label).toBe('hi');
    expect(el.getAttribute('size')).toBe('sm');
  });
});

// Review 2026-11-03 I-08 (WP4b): `el.x = undefined` resets to the default.
describe('property reset', () => {
  afterEach(() => {
    cleanup();
    resetPageState();
  });

  it('assigning undefined resets an input to its default, like removing the attribute', async () => {
    const el = await mount<Host>('<invalid-element page-size="5"></invalid-element>');
    el.pageSize = 7;
    expect(el.pageSize).toBe(7);
    el.pageSize = undefined;
    expect(el.pageSize).toBe(10);
    el.size = 'lg';
    el.size = undefined;
    await el.whenSettled();
    expect(el.size).toBe('sm');
    expect(el.getAttribute('size')).toBe('sm'); // reflected
  });
});
