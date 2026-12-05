import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyDevice,
  getEnvironment,
  observeEnvironment,
  observeViewport,
  type EnvironmentSnapshot,
} from './environment.js';
import { captureConsole, cleanup, resetPageState, stubAnimationFrames, stubMatchMedia, stubViewport, type ViewportStub } from '../testing/index.js';

// Review 2026-11-03 V-19 #1 (environment test gaps). jsdom has no matchMedia: /testing's stub, optionally
// WITHOUT addEventListener (old Safari's addListener / removeListener only — `isLegacy`).
type MediaState = Record<string, boolean>;

let viewport: ViewportStub;

/** Resize the viewport (fires `resize` — harmless while nothing listens). */
function setSize(width: number, height = 800): void {
  viewport.set({ width, height });
}

const DESKTOP: MediaState = {
  '(pointer: coarse)': false,
  '(pointer: fine)': true,
  '(any-pointer: coarse)': false,
  '(hover: hover)': true,
  '(orientation: portrait)': false,
};

const TABLET_LANDSCAPE: MediaState = {
  '(pointer: coarse)': true,
  '(pointer: fine)': false,
  '(any-pointer: coarse)': true,
  '(hover: hover)': false,
  '(orientation: portrait)': false,
};

beforeEach(() => {
  viewport = stubViewport({ width: 1200, height: 800 });
});

afterEach(() => {
  cleanup();
  resetPageState();
  vi.restoreAllMocks();
});

describe('V-19 #1 — an immediate-fire throw (V-01)', () => {
  it('observeEnvironment: logged, the unsubscribe is returned, and it releases the shared listeners', () => {
    const media = stubMatchMedia({ ...DESKTOP });
    const error = captureConsole(['error']);
    let calls = 0;
    let unsub: (() => void) | undefined;
    expect(() => {
      unsub = observeEnvironment(() => {
        calls++;
        throw new Error('boom');
      });
    }).not.toThrow();
    expect(calls).toBe(1);
    expect(error.records.flatMap((r) => r.args).join(' ')).toContain('environment listener threw');
    expect(media.listenerCount()).toBeGreaterThan(0); // the subscription stands
    media.set('(orientation: portrait)', true);
    expect(calls).toBe(2); // still subscribed after the throwing first call
    unsub!();
    expect(media.listenerCount()).toBe(0); // no leak
  });

  it('observeViewport: the same — the throwing first call does not leak the subscription', () => {
    const media = stubMatchMedia({ ...DESKTOP });
    captureConsole(['error']);
    const unsub = observeViewport(() => {
      throw new Error('boom');
    });
    expect(typeof unsub).toBe('function');
    expect(media.listenerCount()).toBeGreaterThan(0);
    unsub();
    expect(media.listenerCount()).toBe(0);
  });
  // BlissElement level (ready still fires, remove() unsubscribes): src/element/hook-errors.test.ts
  // 'a throwing first environmentChanged() still announces ready, and remove() unsubscribes it'.
});

function setBreakpoints(map: Record<string, number>): void {
  window.components!.breakpoints = map;
}

describe('V-19 #1 — window.components.breakpoints set inside a listener (re-entrant recompute)', () => {
  // FIXED (V-19 #1): recompute() is not re-entrant. A listener setting the breakpoints runs a nested
  // recompute that notifies everyone with the new snapshot, then the OUTER dispatchToListeners loop keeps going and
  // hands the remaining listeners the stale outer snapshot ('desktop') as their last notification, while
  // getEnvironment() says 'mobile'.
  it('every subscriber ends on the final breakpoint, not the stale outer snapshot', () => {
    stubMatchMedia({ ...DESKTOP });
    setSize(800); // tablet with the defaults
    let hasReconfigured = false;
    const first: string[] = [];
    const second: string[] = [];
    const unsubA = observeEnvironment(
      (env) => {
        first.push(env.breakpoint);
        if (!hasReconfigured) {
          hasReconfigured = true;
          setBreakpoints({ mobile: 900, desktop: Infinity }); // 800 → mobile
        }
      },
      { shouldFireImmediately: false },
    );
    const unsubB = observeEnvironment((env) => second.push(env.breakpoint), { shouldFireImmediately: false });

    setBreakpoints({ mobile: 500, desktop: Infinity }); // 800 → desktop — notifies A, which reconfigures
    expect(getEnvironment().breakpoint).toBe('mobile');
    expect(first.at(-1)).toBe('mobile');
    expect(second.at(-1)).toBe('mobile');
    unsubA();
    unsubB();
  });
});

describe('V-19 #1 — observeViewport only + window.components.breakpoints across copies', () => {
  it('a copy with only a viewport subscriber re-resolves when another copy owns the accessor', async () => {
    stubMatchMedia({ ...DESKTOP });
    setSize(800);
    vi.resetModules();
    const other = await import('./environment.js'); // another bundle; the accessor stays this copy's
    const unsub = other.observeViewport(() => {});
    expect(other.getEnvironment().breakpoint).toBe('tablet');
    setBreakpoints({ mobile: 900, desktop: Infinity });
    expect(other.getEnvironment().breakpoint).toBe('mobile'); // heard km-breakpoints-change
    unsub();
    other.__resetEnvironment();
  });
});

describe('V-19 #1 — the legacy addListener / removeListener path (old Safari)', () => {
  it('attaches through addListener, hears changes, and detaches through removeListener', () => {
    const media = stubMatchMedia({ ...DESKTOP }, { isLegacy: true });
    const seen: string[] = [];
    const unsub = observeEnvironment((env) => seen.push(env.orientation));
    expect(media.calls.addListener).toBe(5);
    expect(media.calls.addEventListener).toBe(0);
    media.set('(orientation: portrait)', true);
    expect(seen).toEqual(['landscape', 'portrait']);
    unsub();
    expect(media.calls.removeListener).toBe(5);
    expect(media.listenerCount()).toBe(0);
  });

  it('prefers addEventListener when both exist', () => {
    const media = stubMatchMedia({ ...DESKTOP });
    const unsub = observeEnvironment(() => {});
    expect(media.calls.addEventListener).toBe(5);
    expect(media.calls.addListener).toBe(0);
    unsub();
    expect(media.calls.removeEventListener).toBe(5);
    expect(media.calls.removeListener).toBe(0);
  });
});

describe('V-19 #1 — a keyboard-induced height change does not flip the device class (V-05)', () => {
  it('a landscape tablet whose viewport height shrinks to 420 stays a tablet; no environmentChanged', () => {
    const frames = stubAnimationFrames();
    vi.spyOn(screen, 'width', 'get').mockReturnValue(1280);
    vi.spyOn(screen, 'height', 'get').mockReturnValue(800);
    stubMatchMedia({ ...TABLET_LANDSCAPE });
    setSize(1280, 800);
    const seen: EnvironmentSnapshot[] = [];
    const unsub = observeEnvironment((env) => seen.push(env));
    expect(classifyDevice(seen[0]!)).toBe('tablet');

    setSize(1280, 420); // soft keyboard open — fires resize
    frames.flush();
    expect(getEnvironment().viewportHeight).toBe(420);
    expect(classifyDevice(getEnvironment())).toBe('tablet');
    expect(seen).toHaveLength(1); // no discrete flip
    unsub();
  });
});
