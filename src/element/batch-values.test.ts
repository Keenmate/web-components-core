import { afterEach, describe, expect, it } from 'vitest';
import { BlissElement } from './bliss-element.js';
import { define } from './define.js';
import { toBool, toEnum } from '../inputs/converters.js';
import type { InputDef } from '../inputs/types.js';
import { captureConsole, cleanup, mount, nextTick, resetPageState } from '../testing/index.js';

const MODES = ['none', 'excel', 'bogus-preset', 'throws'] as const;
const TRIGGERS = ['click', 'dblclick', 'navigate'] as const;

class PresetElement extends BlissElement {
  protected static override inputs: readonly InputDef[] = [
    {
      configKey: 'mode',
      attribute: 'mode',
      converter: toEnum(MODES, { default: 'none' }),
      getBatchValuesCallback: (mode: unknown) => {
        if (mode === 'excel') return { editTrigger: 'navigate', isEditable: true };
        if (mode === 'none') return { editTrigger: 'dblclick', isEditable: false };
        if (mode === 'bogus-preset') return { editTrigger: 'nope', isEditable: true, unknownKey: 1, mode: 'excel' };
        if (mode === 'throws') throw new Error('boom');
        return null;
      },
    } as InputDef,
    {
      configKey: 'editTrigger',
      attribute: 'edit-trigger',
      converter: toEnum(TRIGGERS, { default: 'dblclick' }),
      shouldReflect: true,
      // one level only — a returned value must never run this
      getBatchValuesCallback: () => ({ isEditable: false }),
    } as InputDef,
    { configKey: 'isEditable', attribute: 'is-editable', converter: toBool('default-false'), default: false, on: 'reinit' },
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
define('preset-element', PresetElement as unknown as CustomElementConstructor);

type Host = PresetElement & { mode: string; editTrigger: string; isEditable: boolean };

describe('getBatchValuesCallback', () => {
  afterEach(() => {
    cleanup();
    resetPageState();
  });

  it('sets the returned inputs synchronously, in one batch', async () => {
    const el = await mount<Host>('preset-element');
    await el.whenSettled();
    el.reinits = 0;

    el.mode = 'excel';
    expect(el.editTrigger).toBe('navigate'); // readable immediately
    expect(el.isEditable).toBe(true);
    expect(el.getAttribute('edit-trigger')).toBe('navigate'); // reflected like a property write
    await nextTick();
    expect(el.reinits).toBe(1); // one rebuild for the whole change
  });

  it('does not run at construction (defaults are seeded as-is)', async () => {
    const el = await mount<Host>('preset-element');
    expect(el.editTrigger).toBe('dblclick');
    expect(el.hasAttribute('edit-trigger')).toBe(false);
  });

  it('an explicit attribute wins in markup, whatever the attribute order', async () => {
    expect((await mount<Host>('<preset-element mode="excel" edit-trigger="click"></preset-element>')).editTrigger).toBe('click');
    expect((await mount<Host>('<preset-element edit-trigger="click" mode="excel"></preset-element>')).editTrigger).toBe('click');
    const el = await mount<Host>('<preset-element mode="excel" edit-trigger="click"></preset-element>');
    expect(el.getAttribute('edit-trigger')).toBe('click'); // markup untouched
  });

  it('in markup, a batch value is reflected at connect', async () => {
    const el = await mount<Host>('<preset-element mode="excel"></preset-element>');
    expect(el.editTrigger).toBe('navigate');
    expect(el.isEditable).toBe(true);
    expect(el.getAttribute('edit-trigger')).toBe('navigate');
  });

  it('an explicit property wins within the batch, whatever the order', async () => {
    const el = await mount<Host>('preset-element');
    el.batch(() => {
      el.editTrigger = 'click';
      el.mode = 'excel';
    });
    expect(el.editTrigger).toBe('click');
    el.batch(() => {
      el.mode = 'none';
      el.editTrigger = 'navigate';
    });
    expect(el.editTrigger).toBe('navigate');
    expect(el.isEditable).toBe(false);
  });

  it('across batches the last write wins', async () => {
    const el = await mount<Host>('preset-element');
    el.editTrigger = 'click';
    await nextTick();
    el.mode = 'excel';
    expect(el.editTrigger).toBe('navigate');
  });

  it('a rejected explicit write is not explicit — the batch value applies', async () => {
    captureConsole(['warn']);
    const el = await mount<Host>('preset-element');
    el.batch(() => {
      el.editTrigger = 'bogus';
      el.mode = 'excel';
    });
    expect(el.editTrigger).toBe('navigate');
  });

  it('a rejected attribute is not explicit either — in markup, whatever the order', async () => {
    captureConsole(['warn']);
    for (const html of [
      '<preset-element edit-trigger="clik" mode="excel"></preset-element>',
      '<preset-element mode="excel" edit-trigger="clik"></preset-element>',
    ]) {
      const el = await mount<Host>(html);
      expect(el.editTrigger).toBe('navigate');
      expect(el.getAttribute('edit-trigger')).toBe('navigate'); // reflected: the bad markup is rewritten
    }
  });

  it('a rejected mode value does not run the callback', async () => {
    captureConsole(['warn']);
    const el = await mount<Host>('preset-element');
    el.mode = 'excel';
    await nextTick();
    el.editTrigger = 'click';
    await nextTick();
    el.mode = 'nope';
    expect(el.mode).toBe('excel');
    expect(el.editTrigger).toBe('click');
  });

  it('removing the attribute runs it with the default', async () => {
    const el = await mount<Host>('<preset-element mode="excel"></preset-element>');
    expect(el.isEditable).toBe(true);
    el.removeAttribute('mode');
    expect(el.mode).toBe('none');
    expect(el.editTrigger).toBe('dblclick');
    expect(el.isEditable).toBe(false);
  });

  it('is one level only — returned values do not run their own callback', async () => {
    const el = await mount<Host>('preset-element');
    el.mode = 'excel'; // sets editTrigger, whose own callback would force isEditable false
    expect(el.isEditable).toBe(true);
  });

  it('invalid values, unknown keys and its own key warn and are skipped; the rest apply', async () => {
    const log = captureConsole(['warn']);
    const el = await mount<Host>('preset-element');
    el.mode = 'bogus-preset';
    expect(el.mode).toBe('bogus-preset');
    expect(el.editTrigger).toBe('dblclick');
    expect(el.isEditable).toBe(true);
    expect(log.lines('warn')).toHaveLength(3);
  });

  it('a throwing callback warns and sets nothing else', async () => {
    const log = captureConsole(['warn']);
    const el = await mount<Host>('preset-element');
    el.mode = 'throws';
    expect(el.mode).toBe('throws');
    expect(el.editTrigger).toBe('dblclick');
    expect(log.lines('warn')).toHaveLength(1);
  });

  it('setProperties() keys count as explicit', async () => {
    const el = await mount<Host>('preset-element');
    el.setProperties({ mode: 'excel', editTrigger: 'click' });
    expect(el.editTrigger).toBe('click');
    expect(el.getAttribute('edit-trigger')).toBe('click');
  });
});
