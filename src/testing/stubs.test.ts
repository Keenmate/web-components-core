import { afterEach, describe, expect, it } from 'vitest';
import { BlissElement } from '../element/bliss-element.js';
import { toBool } from '../inputs/converters.js';
import { copyText } from '../dom/clipboard.js';
import { getEnvironment } from '../environment/environment.js';
import { observeElementSize, type ElementSize } from '../environment/element-size.js';
import {
  cleanup,
  mount,
  resetPageState,
  setElementSize,
  stubAnimationFrames,
  stubClipboard,
  stubElementInternals,
  stubMatchMedia,
  stubResizeObserver,
  stubViewport,
  uniqueTag,
  wait,
} from './index.js';

afterEach(() => {
  cleanup();
  resetPageState();
});

describe('stubMatchMedia', () => {
  it('answers from the map, fires change on set(), and core’s environment reads it', () => {
    const media = stubMatchMedia({ '(pointer: coarse)': true });
    const mql = window.matchMedia('(pointer: coarse)');
    expect(mql.matches).toBe(true);
    expect(window.matchMedia('(unknown)').matches).toBe(false);
    const seen: boolean[] = [];
    mql.addEventListener('change', (e) => seen.push((e as MediaQueryListEvent).matches));
    media.set('(pointer: coarse)', false);
    media.set('(pointer: coarse)', false); // no change → no event
    expect(seen).toEqual([false]);
    media.set('(pointer: coarse)', true);
    expect(getEnvironment().pointer).toBe('coarse');
  });

  it('fire() notifies without a change; listenerCount() and calls show what was attached', () => {
    const media = stubMatchMedia({ '(hover: hover)': true });
    const mql = window.matchMedia('(hover: hover)');
    const seen: boolean[] = [];
    const listener = (e: Event): void => void seen.push((e as MediaQueryListEvent).matches);
    mql.addEventListener('change', listener);
    window.matchMedia('(pointer: fine)').addListener(() => {});
    expect([media.listenerCount('(hover: hover)'), media.listenerCount()]).toEqual([1, 2]);
    media.fire('(hover: hover)');
    expect(seen).toEqual([true]);
    mql.removeEventListener('change', listener);
    expect(media.listenerCount()).toBe(1);
    expect(media.calls).toEqual({ matchMedia: 2, addEventListener: 1, removeEventListener: 1, addListener: 1, removeListener: 0 });
  });

  it('isLegacy: lists have only addListener / removeListener', () => {
    stubMatchMedia({}, { isLegacy: true });
    const mql = window.matchMedia('(hover: hover)');
    expect(mql.addEventListener).toBeUndefined();
    expect(typeof mql.addListener).toBe('function');
  });

  it('cleanup() restores the original matchMedia', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    stubMatchMedia();
    cleanup();
    expect(Object.getOwnPropertyDescriptor(window, 'matchMedia')).toEqual(original);
  });
});

describe('stubViewport', () => {
  it('sets innerWidth / innerHeight; set() fires resize; cleanup() restores', () => {
    const width = window.innerWidth;
    const viewport = stubViewport({ width: 400, height: 700 });
    expect([window.innerWidth, window.innerHeight]).toEqual([400, 700]);
    expect(document.documentElement.clientWidth).toBe(400);
    let resized = 0;
    window.addEventListener('resize', () => resized++, { once: true });
    viewport.set({ width: 1200 });
    expect(window.innerWidth).toBe(1200);
    expect(resized).toBe(1);
    cleanup();
    expect(window.innerWidth).toBe(width);
  });
});

describe('stubResizeObserver + setElementSize', () => {
  it('core’s element-size observer runs on the stub; setElementSize resizes and delivers', async () => {
    const ro = stubResizeObserver();
    const el = document.createElement('div');
    document.body.append(el);
    setElementSize(el, 300, 50);
    const seen: ElementSize[] = [];
    observeElementSize(el, (size) => seen.push(size));
    expect(seen).toEqual([{ width: 300, height: 50 }]); // the immediate measure reads offsetWidth
    setElementSize(el, 500, 60);
    await wait(40); // core throttles size changes (30 ms, trailing)
    expect(seen.at(-1)).toEqual({ width: 500, height: 60 });
    expect(ro.observers.some((o) => o.observed.has(el))).toBe(true);
    expect(el.getBoundingClientRect().width).toBe(500);
    cleanup();
    expect(Object.prototype.hasOwnProperty.call(el, 'offsetWidth')).toBe(false);
  });

  it('trigger() delivers the current size to the observers watching the element', () => {
    const ro = stubResizeObserver();
    const el = document.createElement('div');
    const entries: number[] = [];
    const observer = new ResizeObserver((list) => entries.push(...list.map((e) => e.borderBoxSize[0]!.inlineSize)));
    observer.observe(el);
    setElementSize(el, 10, 10);
    ro.trigger(el);
    observer.unobserve(el);
    ro.trigger(el);
    expect(entries).toEqual([10, 10]);
  });

  it('deliver() hands ONE observer exactly the given entries; shouldDeliver: false holds a resize', () => {
    const ro = stubResizeObserver();
    const el = document.createElement('div');
    const seen: string[] = [];
    const a = new ResizeObserver((list) => seen.push(...list.map((e) => `a:${e.borderBoxSize?.[0]?.inlineSize ?? 'none'}`)));
    const b = new ResizeObserver((list) => seen.push(...list.map((e) => `b:${e.borderBoxSize?.[0]?.inlineSize ?? 'none'}`)));
    a.observe(el);
    b.observe(el);
    setElementSize(el, 20, 10, { shouldDeliver: false });
    expect(seen).toEqual([]);
    ro.observers[1]!.deliver(el, { target: el, borderBoxSize: { inlineSize: 99, blockSize: 1 } }, { target: el, borderBoxSize: null });
    expect(seen).toEqual(['b:20', 'b:99', 'b:none']);
  });

  it('isAvailable: false removes ResizeObserver; cleanup() restores', () => {
    const had = typeof ResizeObserver;
    stubResizeObserver({ isAvailable: false });
    expect(typeof ResizeObserver).toBe('undefined');
    cleanup();
    expect(typeof ResizeObserver).toBe(had);
  });
});

describe('stubAnimationFrames', () => {
  it('queues frames until flush(); a frame queued during flush waits for the next one', () => {
    const frames = stubAnimationFrames();
    const order: string[] = [];
    requestAnimationFrame(() => {
      order.push('a');
      requestAnimationFrame(() => order.push('c'));
    });
    const id = requestAnimationFrame(() => order.push('b'));
    cancelAnimationFrame(id);
    expect(frames.pending).toBe(1);
    expect([frames.requests, frames.cancels]).toEqual([2, 1]);
    expect(frames.flush()).toBe(1);
    expect(order).toEqual(['a']);
    frames.flush();
    expect(order).toEqual(['a', 'c']);
  });

  it('isAvailable: false removes rAF; cleanup() restores', () => {
    const had = typeof requestAnimationFrame;
    stubAnimationFrames({ isAvailable: false });
    expect(typeof requestAnimationFrame).toBe('undefined');
    cleanup();
    expect(typeof requestAnimationFrame).toBe(had);
  });
});

describe('stubClipboard', () => {
  it('records writes, answers reads, can reject; core’s copyText uses it', async () => {
    const clip = stubClipboard({ text: 'start' });
    expect(await navigator.clipboard.readText()).toBe('start');
    expect(await copyText('hello')).toBe(true);
    expect(clip.writes).toEqual(['hello']);
    expect(clip.text).toBe('hello');
    clip.isRejecting = true;
    await expect(navigator.clipboard.writeText('x')).rejects.toThrow();
  });

  it('isAvailable: false — no navigator.clipboard; cleanup() restores', () => {
    const before = navigator.clipboard;
    stubClipboard({ isAvailable: false });
    expect(navigator.clipboard).toBeUndefined();
    cleanup();
    expect(navigator.clipboard).toBe(before);
  });
});

describe('stubElementInternals', () => {
  class Field extends BlissElement {
    static formAssociated = true;
    protected static override inputs = [{ configKey: 'isRequired', attribute: 'required', converter: toBool('presence'), on: 'update' as const, shouldReflect: true }];
    fail(message: string | null): void {
      this.setFormatError(message === null ? null : new Error(message), message ?? undefined);
    }
    protected override isValueEmpty(): boolean {
      return true;
    }
  }
  const tag = uniqueTag('field');
  customElements.define(tag, Field as unknown as CustomElementConstructor);

  it('validity through the stub; attached once', async () => {
    const el = document.createElement(tag) as Field;
    const internals = stubElementInternals(el);
    await mount(el);
    el.fail('Bad value.');
    expect(el.validity?.customError).toBe(true);
    expect(el.validationMessage).toBe('Bad value.');
    let invalid = 0;
    el.addEventListener('invalid', () => invalid++);
    expect(el.checkValidity()).toBe(false);
    expect(invalid).toBe(1);
    expect(internals.validityCalls.at(-1)).toEqual([{ customError: true }, 'Bad value.']);
    el.fail(null);
    expect(el.validity?.valid).toBe(true);
    expect(internals.attachCount).toBe(1);
  });

  it('required → valueMissing, aria-required and :state(required) land on the stub', async () => {
    const el = document.createElement(tag) as Field;
    const internals = stubElementInternals(el);
    await mount(el, { attrs: { required: true } });
    expect(el.validity?.valueMissing).toBe(true);
    expect(internals.ariaRequired).toBe('true');
    expect(internals.states.has('required')).toBe(true);
    internals.setFormValue('v');
    expect(internals.formValue).toBe('v');
  });

  it('isAvailable: false removes attachInternals (core degrades: no internals)', () => {
    const el = document.createElement(tag) as Field;
    stubElementInternals(el, { isAvailable: false });
    expect(el.attachInternals).toBeUndefined();
    el.fail('x');
    expect(el.validity).toBeUndefined();
  });
});
