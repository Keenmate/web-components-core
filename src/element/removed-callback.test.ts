import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlissElement } from './bliss-element.js';
import { define } from './define.js';
import {
  afterRemovalCheck,
  cleanup,
  mount,
  nextTick,
  onCleanup,
  resetPageState,
  stubAnimationFrames,
} from '../testing/index.js';

class RemovableElement extends BlissElement {
  readonly events: string[] = [];
  protected override reinit(): void {
    this.events.push('reinit');
  }
  protected override connect(): void {
    this.events.push('connect');
  }
  protected override disconnect(): void {
    this.events.push('disconnect');
  }
  protected override removedCallback(): void {
    this.events.push('removed');
  }
}
define('removable-element', RemovableElement as unknown as CustomElementConstructor);

class PlainElement extends BlissElement {}
define('plain-removable-element', PlainElement as unknown as CustomElementConstructor);

describe('removedCallback()', () => {
  afterEach(() => {
    cleanup();
    resetPageState();
  });

  it('fires after disconnect() when the element stays detached', async () => {
    const el = await mount(new RemovableElement());
    el.events.length = 0;
    el.remove();
    expect(el.events).toEqual(['disconnect']); // not synchronous
    await afterRemovalCheck();
    expect(el.events).toEqual(['disconnect', 'removed']);
  });

  it('does NOT fire for a synchronous DOM move', async () => {
    const el = new RemovableElement();
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    a.appendChild(el);
    el.events.length = 0;
    b.appendChild(el); // disconnect → connect in one task
    await afterRemovalCheck();
    expect(el.events).toEqual(['disconnect', 'connect']);
  });

  it('does NOT fire when re-added before the next frame', async () => {
    const el = await mount(new RemovableElement());
    el.events.length = 0;
    el.remove();
    await nextTick(); // a microtask later — still before the frame
    document.body.appendChild(el);
    await afterRemovalCheck();
    expect(el.events).toEqual(['disconnect', 'connect']);
  });

  it('re-adding after it fired is a fresh activation: connect() as usual, no forced reinit()', async () => {
    const el = await mount(new RemovableElement());
    el.remove();
    await afterRemovalCheck();
    el.events.length = 0;
    document.body.appendChild(el);
    expect(el.events).toEqual(['connect']);
    await expect(el.whenSettled()).resolves.toBeUndefined();
    // and a later removal fires it again
    el.remove();
    await afterRemovalCheck();
    expect(el.events).toEqual(['connect', 'disconnect', 'removed']);
  });

  it('falls back to a macrotask when requestAnimationFrame is unavailable', async () => {
    stubAnimationFrames({ isAvailable: false }); // an environment without rAF
    const el = await mount(new RemovableElement());
    el.events.length = 0;
    el.remove();
    await afterRemovalCheck();
    expect(el.events).toEqual(['disconnect', 'removed']);
  });

  it('schedules nothing when the hook is not overridden', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout'); // testing: allow — "schedules nothing" = no timer at all; a call spy on setTimeout is the runner's job, /testing has no timer helper
    onCleanup(() => spy.mockRestore());
    const frames = stubAnimationFrames();
    const el = new PlainElement();
    document.body.appendChild(el);
    el.remove();
    expect(spy).not.toHaveBeenCalled();
    expect(frames.requests).toBe(0);
  });
});
