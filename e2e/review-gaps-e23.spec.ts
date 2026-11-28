import { test, expect, loadFixture, expectUnchanged, getRecordedCalls } from './fixtures';
import type { Page } from './fixtures';

// Review 2026-11-03 E-23 (e2e part): browser semantics jsdom only approximates.
// The test elements' hooks are the devkit's call recorders (window.fixture.kit.createCallRecorder —
// the classes are defined inside the evaluate, after the page loaded).
//
// Fixture: test/upgrade.html (a blank page that exposes core on window.fixture.core)

/** The recorded hook calls, in order: `name` or `name:arg`. */
const hookCalls = async (page: Page) => (await getRecordedCalls(page)).map((call) => (call.args.length ? `${call.name}:${call.args[0]}` : call.name));

test.beforeEach(async ({ page }) => {
  await loadFixture(page, 'upgrade');
});

test('E-23 e2e #2: moving a form-associated element between fieldsets flips disabled without a rebuild', async ({ page }) => {
  const result = await page.evaluate(() => {
    const { BlissElement, define, toBool } = (window as any).fixture.core;
    const { createCallRecorder } = (window as any).fixture.kit;
    const recordReinit = createCallRecorder('reinit');
    const recordUpdate = createCallRecorder('update', undefined, { mapArgs: () => [] });
    const recordConnect = createCallRecorder('connect');
    const recordDisconnect = createCallRecorder('disconnect');
    const recordDisabledChanged = createCallRecorder('disabledChanged');
    class Moved extends BlissElement {
      static formAssociated = true;
      static inputs = [{ configKey: 'isDisabled', attribute: 'disabled', converter: toBool('presence'), default: false, shouldReflect: true }];
      reinit() {
        recordReinit(this.isEffectivelyDisabled);
      }
      update() {
        recordUpdate();
      }
      connect() {
        recordConnect();
      }
      disconnect() {
        recordDisconnect();
      }
      disabledChanged(isDisabled: boolean) {
        recordDisabledChanged(isDisabled);
      }
    }
    define('e23-moved-el', Moved);
    const enabled = document.createElement('fieldset');
    const disabled = document.createElement('fieldset');
    disabled.disabled = true;
    document.body.append(enabled, disabled);
    const el = document.createElement('e23-moved-el') as any;
    enabled.appendChild(el);
    const states: boolean[] = [el.isEffectivelyDisabled];
    disabled.appendChild(el); // move into the disabled fieldset
    states.push(el.isEffectivelyDisabled, el.isDisabled, el.hasAttribute('disabled'));
    enabled.appendChild(el); // and back
    states.push(el.isEffectivelyDisabled);
    return { states };
  });
  const calls = await hookCalls(page);
  expect(result.states).toEqual([false, true, false, false, false]); // the fieldset never writes isDisabled
  expect(calls.filter((c) => c.startsWith('reinit'))).toEqual(['reinit:false']); // moves never rebuild
  expect(calls).not.toContain('update');
  expect(calls.filter((c) => c.startsWith('disabledChanged'))).toEqual(['disabledChanged:true', 'disabledChanged:false']);
});

test('E-23 #12: adoptNode into an iframe document adopts the motion presets there; no removedCallback', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { BlissElement, define } = (window as any).fixture.core;
    const { createCallRecorder } = (window as any).fixture.kit;
    const recordReinit = createCallRecorder('reinit', undefined, { mapArgs: () => [] });
    const recordConnect = createCallRecorder('connect');
    const recordDisconnect = createCallRecorder('disconnect');
    const recordRemoved = createCallRecorder('removedCallback');
    class Travelling extends BlissElement {
      reinit() {
        recordReinit();
      }
      connect() {
        recordConnect();
      }
      disconnect() {
        recordDisconnect();
      }
      removedCallback() {
        recordRemoved();
      }
    }
    define('e23-travelling-el', Travelling);
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    const el = document.createElement('e23-travelling-el') as any;
    el.id = 'travelling';
    el.motion = 'snappy';
    document.body.appendChild(el);
    const motionIn = (d: Document): boolean =>
      [...d.adoptedStyleSheets].some((s) => [...s.cssRules].some((r) => r.cssText.includes('data-motion'))) ||
      [...d.querySelectorAll('style')].some((s) => (s.textContent ?? '').includes('data-motion'));
    const before = motionIn(doc);
    doc.body.appendChild(doc.adoptNode(el));
    const after = motionIn(doc);
    return { before, after, dataMotion: el.getAttribute('data-motion') };
  });
  expect(result.before).toBe(false);
  expect(result.after).toBe(true);
  expect(result.dataMotion).toBe('snappy');
  // The move's removal check (a frame later, or the macrotask fallback) finds it connected.
  expect(await expectUnchanged(() => hookCalls(page))).toEqual(['reinit', 'connect', 'disconnect', 'connect']);

  await page.evaluate(() => document.querySelector('iframe')!.contentDocument!.getElementById('travelling')!.remove());
  await expect.poll(() => hookCalls(page)).toEqual(['reinit', 'connect', 'disconnect', 'connect', 'disconnect', 'removedCallback']);
});
