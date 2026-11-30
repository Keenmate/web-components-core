import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlissElement } from '../element/bliss-element.js';
import { toInt, toText } from '../inputs/converters.js';
import type { Converter, InputDef } from '../inputs/types.js';
import {
  afterRemovalCheck,
  cleanup,
  defineOnce,
  listen,
  mount,
  mountBeforeUpgrade,
  nextTask,
  nextTick,
  onCleanup,
  resetPageState,
  runConverter,
  stubAnimationFrames,
  uniqueTag,
  wait,
  waitForEvent,
} from './index.js';

class Widget extends BlissElement<{ ping: { n: number } }> {
  protected static override inputs: readonly InputDef[] = [
    { configKey: 'height', attribute: 'height', converter: toInt({ default: 10 }), on: 'reinit' },
    { configKey: 'label', attribute: 'label', converter: toText({ default: '' }), on: 'update' },
  ];
  protected static override events = ['ping'];
  reinits = 0;
  connects = 0;
  removed = 0;
  destroyed = 0;
  protected override reinit(): void {
    this.reinits += 1;
  }
  protected override connect(): void {
    this.connects += 1;
  }
  protected override removedCallback(): void {
    this.removed += 1;
  }
  protected override destroyCallback(): void {
    this.destroyed += 1;
  }
  firePing(n: number): void {
    this.emit('ping', { n });
  }
}
type WidgetEl = Widget & { height: number; label: string; onPing: ((d: unknown) => void) | null };

/** A fresh subclass per tag — a constructor can be registered under one tag only. */
const freshWidget = (): CustomElementConstructor => class extends Widget {} as unknown as CustomElementConstructor;
const widgetTag = (): string => defineOnce(uniqueTag('w'), freshWidget());

afterEach(() => {
  cleanup();
  resetPageState();
});

describe('uniqueTag / defineOnce', () => {
  it('uniqueTag returns distinct valid tags', () => {
    const a = uniqueTag('w');
    const b = uniqueTag('w');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^w-\d+$/);
  });

  it('defineOnce does not throw on a repeat define', () => {
    const tag = uniqueTag();
    const ctor = freshWidget();
    defineOnce(tag, ctor);
    expect(() => defineOnce(tag, ctor)).not.toThrow();
  });

  it('defineOnce throws when the tag is taken by a different class', () => {
    const tag = defineOnce(uniqueTag(), freshWidget());
    expect(() => defineOnce(tag, freshWidget())).toThrow(/already defined by a different class/);
  });

  it('uniqueTag never repeats across copies of core', async () => {
    const a = uniqueTag('x');
    vi.resetModules();
    const other = await import('./fixtures.js'); // a second module instance = another bundle
    expect(other.uniqueTag('x')).not.toBe(a);
  });
});

describe('mount', () => {
  it('a tag name: attrs + props before connect, appended to body, first build awaited (settled + ready)', async () => {
    const tag = widgetTag();
    const onPing = (): void => {};
    const el = await mount<WidgetEl>(tag, { attrs: { height: 20, label: 'hi', hidden: false, 'data-on': true }, props: { onPing } });
    expect(el.parentElement).toBe(document.body);
    expect(el.height).toBe(20);
    expect(el.label).toBe('hi');
    expect(el.hasAttribute('hidden')).toBe(false);
    expect(el.getAttribute('data-on')).toBe('');
    expect(el.onPing).toBe(onPing);
    expect(el.reinits).toBe(1);
    expect(el.connects).toBe(1);
    expect(el.isReady).toBe(true);
  });

  it('an object attribute is written as JSON (no hand escaping)', async () => {
    const el = await mount('div', { attrs: { 'data-labels': { a: 'x "y"' } } });
    expect(JSON.parse(el.getAttribute('data-labels')!)).toEqual({ a: 'x "y"' });
  });

  it('a pre-built element and a plain host <div> (no BlissElement surface)', async () => {
    const tag = widgetTag();
    const pre = document.createElement(tag) as WidgetEl;
    pre.label = 'set before connect';
    const el = await mount(pre);
    expect(el).toBe(pre);
    expect(el.label).toBe('set before connect');
    const host = await mount(document.createElement('div'));
    expect(host.isConnected).toBe(true);
  });

  it('HTML markup; a detached parent is connected first', async () => {
    const tag = widgetTag();
    const parent = document.createElement('form');
    const el = await mount<WidgetEl>(`<${tag} height="7"></${tag}>`, { parent });
    expect(parent.isConnected).toBe(true);
    expect(el.parentElement).toBe(parent);
    expect(el.height).toBe(7);
  });

  it('does not hang on a defer-held element (release in the test)', async () => {
    const tag = widgetTag();
    const el = await mount<WidgetEl>(tag, { attrs: { defer: true } });
    expect(el.reinits).toBe(0);
    el.release();
    expect(el.reinits).toBe(1);
  });
});

describe('cleanup', () => {
  it('destroys BlissElements (any depth) and removes everything the test added to body', async () => {
    const tag = widgetTag();
    const el = await mount<WidgetEl>(tag);
    const wrapper = document.createElement('section');
    const nested = document.createElement(tag) as WidgetEl;
    wrapper.append(nested);
    document.body.append(wrapper, document.createElement('button'), document.createTextNode('stray'));
    cleanup();
    expect(document.body.childNodes.length).toBe(0);
    expect(el.isDestroyed).toBe(true);
    expect(nested.isDestroyed).toBe(true);
    expect(el.destroyed).toBe(1);
  });

  it('runs onCleanup registrations first, newest first, and once', async () => {
    const order: string[] = [];
    const el = await mount<WidgetEl>(widgetTag());
    onCleanup(() => order.push(`a:${el.isDestroyed}`));
    onCleanup(() => order.push('b'));
    cleanup();
    cleanup();
    expect(order).toEqual(['b', 'a:false']);
  });

  it('every step runs even if one throws; the error is rethrown', async () => {
    const el = await mount<WidgetEl>(widgetTag());
    onCleanup(() => {
      throw new Error('boom');
    });
    expect(() => cleanup()).toThrow('boom');
    expect(el.isDestroyed).toBe(true);
    expect(el.isConnected).toBe(false);
  });
});

describe('mountBeforeUpgrade', () => {
  it('captures properties set before the class is defined', async () => {
    const el = mountBeforeUpgrade<WidgetEl>(uniqueTag(), freshWidget(), (e) => {
      e.height = 33; // set while still a plain HTMLElement
    });
    await el.whenSettled();
    expect(el.height).toBe(33); // routed through the setter on upgrade
    expect(el.reinits).toBe(1);
  });

  it('shouldConnect: false upgrades the element detached', async () => {
    const el = mountBeforeUpgrade<WidgetEl>(uniqueTag(), freshWidget(), (e) => {
      e.height = 5;
    }, { shouldConnect: false });
    expect(el.isConnected).toBe(false);
    // happy-dom's customElements.upgrade() is a no-op: there the element upgrades when it connects.
    if (!navigator.userAgent.includes('HappyDOM')) {
      expect(el).toBeInstanceOf(Widget);
      expect(el.height).toBe(5);
      expect(el.reinits).toBe(0);
    }
    await mount(el);
    expect(el.height).toBe(5);
    expect(el.reinits).toBe(1);
  });

  it('throws on an already-defined tag instead of skipping the pre-upgrade path', () => {
    const tag = widgetTag();
    expect(() => mountBeforeUpgrade(tag, freshWidget(), () => {})).toThrow(/already defined/);
  });
});

describe('listen', () => {
  it('records events of one or several names and exposes the details', async () => {
    const el = await mount<WidgetEl>(widgetTag());
    const spy = listen<CustomEvent<{ n: number }>>(el, ['ping', 'other']);
    el.firePing(1);
    el.dispatchEvent(new CustomEvent('other', { detail: 'x' }));
    el.firePing(2);
    expect(spy.count).toBe(3);
    expect(spy.details).toEqual([{ n: 1 }, 'x', { n: 2 }]);
    expect(spy.lastDetail).toEqual({ n: 2 });
    spy.stop();
    el.firePing(3);
    expect(spy.count).toBe(3);
  });

  it('withTwins: one ordered log of twin calls and DOM events; a handler already set still runs and is put back', async () => {
    const tag = widgetTag();
    const el = document.createElement(tag) as WidgetEl & { onReady: unknown };
    const own: unknown[] = [];
    const handler = (d: unknown): void => void own.push(d);
    el.onPing = handler;
    const spy = listen(el, ['ready', 'ping'], { withTwins: true });
    await mount(el);
    el.firePing(1);
    expect(spy.log.map((e) => `${e.kind}:${e.name}`)).toEqual(['twin:ready', 'event:ready', 'twin:ping', 'event:ping']);
    expect(spy.log[2]!.detail).toBe(spy.log[3]!.detail); // the same object
    expect(own).toHaveLength(1);
    spy.stop();
    expect(el.onPing).toBe(handler);
    expect(el.onReady).toBeNull();
  });

  it('cleanup() stops a spy the test left running', () => {
    const spy = listen(window, 'ping');
    cleanup();
    window.dispatchEvent(new CustomEvent('ping'));
    expect(spy.count).toBe(0);
  });

  it('waitForEvent resolves with the next event and rejects on timeout', async () => {
    const target = new EventTarget();
    const next = waitForEvent(target, 'ping');
    target.dispatchEvent(new CustomEvent('ping', { detail: 1 }));
    await expect(next).resolves.toMatchObject({ detail: 1 });
    await expect(waitForEvent(target, 'never', { timeout: 5 })).rejects.toThrow(/no "never" event/);
  });
});

describe('waits', () => {
  it('nextTick(n) waits n microtasks; nextTask waits a macrotask; wait(ms) waits ms', async () => {
    const seen: string[] = [];
    void Promise.resolve().then(() => Promise.resolve()).then(() => seen.push('micro2'));
    await nextTick();
    expect(seen).toEqual([]);
    await nextTick(3);
    expect(seen).toEqual(['micro2']);
    setTimeout(() => seen.push('task'), 0);
    await nextTask();
    expect(seen).toContain('task');
    const start = Date.now();
    await wait(15);
    expect(Date.now() - start).toBeGreaterThanOrEqual(10);
  });

  it('afterRemovalCheck waits past core’s removal check', async () => {
    const el = await mount<WidgetEl>(widgetTag());
    el.remove();
    expect(el.removed).toBe(0);
    await afterRemovalCheck();
    expect(el.removed).toBe(1);
  });

  it('afterRemovalCheck flushes stubbed animation frames itself', async () => {
    stubAnimationFrames();
    const el = await mount<WidgetEl>(widgetTag());
    el.remove();
    await afterRemovalCheck();
    expect(el.removed).toBe(1);
  });
});

describe('runConverter', () => {
  it('reports the invalid flag + reason next to the returned fallback', () => {
    expect(runConverter(toInt({ default: 3 }), '12')).toEqual({ value: 12, isInvalid: false, reason: undefined });
    const bad = runConverter(toInt({ default: 3 }), 'abc');
    expect(bad.isInvalid).toBe(true);
    expect(runConverter(toInt({ default: 3 }), null).isInvalid).toBe(false);
  });

  it('passes the attribute name and reader; a converter without fromAttribute passes raw through', () => {
    const seen: unknown[] = [];
    const conv: Converter<string> = {
      fromAttribute: (raw, reader, attr, report) => {
        seen.push(attr, reader.getAttribute('other'));
        if (raw === 'no') report?.('nope');
        return raw ?? '';
      },
    };
    const reader = { getAttribute: (n: string) => (n === 'other' ? 'o' : null), hasAttribute: () => true };
    expect(runConverter(conv, 'no', { attribute: 'mode', reader })).toEqual({ value: 'no', isInvalid: true, reason: 'nope' });
    expect(seen).toEqual(['mode', 'o']);
    expect(runConverter({} as Converter<unknown>, 'raw').value).toBe('raw');
  });
});
