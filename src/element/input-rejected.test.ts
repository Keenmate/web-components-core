import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlissElement, INPUT_REJECTED_EVENT, type InputRejection } from './bliss-element.js';
import { define } from './define.js';
import { toEnum, toInt, toObject } from '../inputs/converters.js';
import type { InputDef } from '../inputs/types.js';
import { captureConsole, cleanup, mount, resetPageState, type ConsoleCapture } from '../testing/index.js';

// `input-rejected` (SPEC §6): a refused write is reported to the page, not only logged —
// a wrapper (Svelte / React / LiveView) can surface it or revert its own bound value.

class RejectingElement extends BlissElement {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'limit', attribute: 'limit', converter: toInt({ min: 1, default: 50 }) },
    { configKey: 'size', attribute: 'size', converter: toEnum(['sm', 'lg'], { default: 'sm' }), shouldReflect: true },
    { configKey: 'labels', attribute: 'labels', converter: toObject() },
    { configKey: 'icons', converter: toObject({ default: { a: 'default' } }) },
    { configKey: 'theme', converter: toObject(), default: { a: 'default' } },
  ];
}
define('rejecting-element', RejectingElement as unknown as CustomElementConstructor);

type El = RejectingElement & { limit: number; size: string; labels: Record<string, string> | null | undefined; icons: Record<string, string> | undefined; theme: Record<string, string> | undefined; onInputRejected: ((d: InputRejection) => void) | null };

/** The plain data of an event detail (the non-enumerable controller / element are left out). */
const data = (detail: unknown) => ({ ...(detail as object) });

describe('input-rejected', () => {
  let log: ConsoleCapture;
  beforeEach(() => {
    log = captureConsole(['warn']);
  });
  afterEach(() => {
    cleanup();
    resetPageState();
  });

  it('an invalid attribute fires it synchronously, with the reason and the kept value', async () => {
    const el = await mount<El>('rejecting-element');
    const seen: unknown[] = [];
    el.addEventListener(INPUT_REJECTED_EVENT, (e) => seen.push(data((e as CustomEvent).detail)));
    el.setAttribute('limit', 'abc');
    expect(seen).toEqual([
      { configKey: 'limit', attribute: 'limit', value: 'abc', reason: 'expected an integer', kept: 50, source: 'attribute' },
    ]);
  });

  // WORK-PLAN item 12 (tv finding) → decision Q-A: `toObject()` with no default admits null as "unset" (the rule of
  // nullable toText / toInt / toEnum and toFunction) — `el.labels = null` clears the labels without a warning. With a
  // default map (converter `default` or row `default`) null stays refused: kept + reported; undefined resets.
  it('a toObject input with no default: null clears it (no warning, no input-rejected)', async () => {
    const el = await mount<El>('rejecting-element');
    const seen: unknown[] = [];
    el.addEventListener(INPUT_REJECTED_EVENT, (e) => seen.push(data((e as CustomEvent).detail)));
    el.labels = { 'buttons.ok': 'Dobře' };
    el.labels = null;
    await el.whenSettled();
    expect(el.labels).toBeNull();
    expect(seen).toEqual([]);
    expect(log.lines('warn')).toEqual([]);
  });

  it('a toObject input with a default map: null is refused (kept + reported); undefined resets to the default', async () => {
    const el = await mount<El>('rejecting-element');
    const seen: unknown[] = [];
    el.addEventListener(INPUT_REJECTED_EVENT, (e) => seen.push(data((e as CustomEvent).detail)));
    for (const key of ['icons', 'theme'] as const) {
      el[key] = { a: 'x' };
      el[key] = null as unknown as undefined;
      await el.whenSettled();
      expect(el[key]).toEqual({ a: 'x' });
      el[key] = undefined;
      await el.whenSettled();
      expect(el[key]).toEqual({ a: 'default' });
    }
    expect(seen).toEqual([
      { configKey: 'icons', value: null, kept: { a: 'x' }, source: 'property' },
      { configKey: 'theme', value: null, kept: { a: 'x' }, source: 'property' },
    ]);
    expect(log.lines('warn').length).toBeGreaterThan(0);
  });

  it('an invalid property fires it before the assignment returns; the twin gets the same detail', async () => {
    const el = await mount<El>('rejecting-element');
    const twin = vi.fn();
    el.onInputRejected = twin;
    let fromEvent: unknown;
    el.addEventListener(INPUT_REJECTED_EVENT, (e) => (fromEvent = (e as CustomEvent).detail));
    el.limit = 20;
    el.limit = -5;
    expect(twin).toHaveBeenCalledOnce();
    expect(data(twin.mock.calls[0]![0])).toEqual({ configKey: 'limit', value: -5, kept: 20, source: 'property' });
    expect(fromEvent).toBe(twin.mock.calls[0]![0]);
  });

  it('bubbles, is not composed, and carries the element', async () => {
    const el = await mount<El>('rejecting-element');
    let event: CustomEvent | undefined;
    document.body.addEventListener(INPUT_REJECTED_EVENT, (e) => (event = e as CustomEvent));
    el.size = 'xl';
    expect(event?.bubbles).toBe(true);
    expect(event?.composed).toBe(false);
    expect(event?.detail.element).toBe(el);
  });

  it('a valid write, a removal and an undefined reset fire nothing', async () => {
    const el = await mount<El>('rejecting-element');
    const listener = vi.fn();
    el.addEventListener(INPUT_REJECTED_EVENT, listener);
    el.setAttribute('limit', '7');
    el.removeAttribute('limit');
    el.limit = 9;
    el.limit = undefined as never;
    expect(listener).not.toHaveBeenCalled();
  });

  it('core-declared properties report too (motion attribute and property, responsive)', async () => {
    const el = await mount<El>('rejecting-element');
    const seen: InputRejection[] = [];
    el.addEventListener(INPUT_REJECTED_EVENT, (e) => seen.push((e as CustomEvent).detail));
    el.setAttribute('motion', 'fast');
    (el as unknown as { motion: unknown }).motion = 'turbo';
    (el as unknown as { responsive: unknown }).responsive = [1];
    el.setAttribute('responsive', '{oops');
    expect(seen.map((r) => [r.configKey, r.source, r.value])).toEqual([
      ['motion', 'attribute', 'fast'],
      ['motion', 'property', 'turbo'],
      ['responsive', 'property', [1]],
      ['responsive', 'attribute', '{oops'],
    ]);
    expect(seen[0]!.kept).toBe('auto');
  });

  it('a value assigned before upgrade fires on the next microtask, after the constructor', async () => {
    const tag = 'rejecting-late-element';
    const el = document.createElement(tag) as unknown as El & Record<string, unknown>;
    el.limit = 0 as never; // an own property on the not-yet-upgraded element
    const listener = vi.fn();
    el.addEventListener(INPUT_REJECTED_EVENT, listener);
    class Late extends RejectingElement {}
    define(tag, Late as unknown as CustomElementConstructor);
    customElements.upgrade(el as unknown as Node);
    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledOnce();
    expect(data((listener.mock.calls[0]![0] as CustomEvent).detail)).toMatchObject({ configKey: 'limit', value: 0, kept: 50 });
  });
});

describe('setProperties() returns what it refused', () => {
  let log: ConsoleCapture;
  beforeEach(() => {
    log = captureConsole(['warn']);
  });
  afterEach(() => {
    cleanup();
    resetPageState();
  });

  it('[] when everything applies', async () => {
    const el = await mount<El>('rejecting-element');
    expect(el.setProperties({ limit: 5, size: 'lg' })).toEqual([]);
    expect(el.limit).toBe(5);
  });

  it('invalid values and unknown keys, in order; the valid ones still apply; each also fires the event', async () => {
    const el = await mount<El>('rejecting-element');
    const listener = vi.fn();
    el.addEventListener(INPUT_REJECTED_EVENT, listener);
    const rejected = el.setProperties({ limit: 'abc', size: 'lg', colour: 'red', motion: 'turbo' });
    expect(rejected).toEqual([
      { configKey: 'limit', value: 'abc', kept: 50, source: 'property' },
      { configKey: 'colour', value: 'red', reason: 'not an input of <rejecting-element>', kept: undefined, source: 'property' },
      expect.objectContaining({ configKey: 'motion', value: 'turbo', kept: 'auto', source: 'property' }),
    ]);
    expect(el.size).toBe('lg');
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('a nested setProperties() (from a listener) returns its own rejections only', async () => {
    const el = await mount<El>('rejecting-element');
    let inner: InputRejection[] | undefined;
    let isNested = false;
    el.addEventListener(INPUT_REJECTED_EVENT, () => {
      if (isNested) return; // the inner call's own rejection fires this listener too
      isNested = true;
      inner = el.setProperties({ size: 'xxl' });
    });
    const outer = el.setProperties({ limit: 0 });
    expect(outer.map((r) => r.configKey)).toEqual(['limit']);
    expect(inner?.map((r) => r.configKey)).toEqual(['size']);
  });
});
