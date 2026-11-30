import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { fitToVisibleViewport } from './keyboard-inset.js';
import { cleanup, resetPageState, stubAnimationFrames, type AnimationFramesStub } from '../testing/index.js';

/**
 * jsdom implements neither `window.visualViewport` nor a real rAF loop, so we
 * stub both: a minimal EventTarget-backed viewport we can drive by hand, and a
 * manual frame queue (`frames.flush()` applies a scheduled write).
 */
class FakeViewport extends EventTarget {
  height = 800;
  offsetTop = 0;
  scale = 1;
  resizeTo(height: number, offsetTop = 0): void {
    this.height = height;
    this.offsetTop = offsetTop;
    this.dispatchEvent(new Event('resize'));
  }
}

describe('fitToVisibleViewport', () => {
  let vp: FakeViewport;
  let frames: AnimationFramesStub;

  beforeEach(() => {
    vp = new FakeViewport();
    frames = stubAnimationFrames();
    // jsdom's window.visualViewport is undefined; define it for the test.
    Object.defineProperty(window, 'visualViewport', { value: vp, configurable: true });
  });

  afterEach(() => {
    cleanup();
    resetPageState();
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true });
  });

  it('pins the panel to the visual viewport height + offset on attach', () => {
    const panel = document.createElement('div');
    fitToVisibleViewport(panel);
    frames.flush();
    expect(panel.style.height).toBe('800px');
    expect(panel.style.top).toBe('0px');
  });

  it('shrinks the panel as the keyboard opens (viewport resize)', () => {
    const panel = document.createElement('div');
    fitToVisibleViewport(panel);
    frames.flush();
    vp.resizeTo(500, 40); // keyboard opens: shorter viewport, scrolled down
    frames.flush();
    expect(panel.style.height).toBe('500px');
    expect(panel.style.top).toBe('40px');
  });

  // Review V-14 ---------------------------------------------------------------
  it('leaves the panel alone while pinch-zoomed, and follows again at scale 1', () => {
    const panel = document.createElement('div');
    fitToVisibleViewport(panel);
    frames.flush();
    vp.scale = 2;
    vp.resizeTo(400, 120); // zoomed in: the visual viewport is small, not because of a keyboard
    frames.flush();
    expect(panel.style.height).toBe('800px');
    vp.scale = 1;
    vp.resizeTo(500, 40);
    frames.flush();
    expect(panel.style.height).toBe('500px');
  });

  it("cleanup puts back the panel's own inline height / top", () => {
    const panel = document.createElement('div');
    panel.style.height = '90vh';
    panel.style.top = '5vh';
    const cleanup = fitToVisibleViewport(panel);
    frames.flush();
    expect(panel.style.height).toBe('800px');
    cleanup();
    expect(panel.style.height).toBe('90vh');
    expect(panel.style.top).toBe('5vh');
  });

  it("tracks the panel's own window (a panel inside an iframe)", () => {
    const iframe = document.createElement('iframe');
    document.body.appendChild(iframe);
    const frameView = iframe.contentWindow!;
    const frameVp = new FakeViewport();
    frameVp.height = 300;
    Object.defineProperty(frameView, 'visualViewport', { value: frameVp, configurable: true });
    Object.defineProperty(frameView, 'requestAnimationFrame', { value: window.requestAnimationFrame, configurable: true });
    const panel = iframe.contentDocument!.createElement('div');
    fitToVisibleViewport(panel);
    frames.flush();
    expect(panel.style.height).toBe('300px'); // the iframe's viewport, not the top window's 800
  });

  it('cleanup detaches listeners and clears the inline geometry', () => {
    const panel = document.createElement('div');
    const cleanup = fitToVisibleViewport(panel);
    frames.flush();
    cleanup();
    expect(panel.style.height).toBe('');
    expect(panel.style.top).toBe('');
    vp.resizeTo(300); // must be ignored after cleanup
    frames.flush();
    expect(panel.style.height).toBe('');
  });

  it('cleanup cancels a frame queued before it (fast open → close)', () => {
    const panel = document.createElement('div');
    const cleanup = fitToVisibleViewport(panel); // queues the first write
    cleanup();
    frames.flush();
    expect(panel.style.height).toBe('');
    expect(panel.style.top).toBe('');
  });

  it('is a no-op returning a no-op cleanup when visualViewport is unavailable', () => {
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true });
    const panel = document.createElement('div');
    const cleanup = fitToVisibleViewport(panel);
    frames.flush();
    expect(panel.style.height).toBe('');
    expect(() => cleanup()).not.toThrow();
  });
});
