import { test, expect, loadFixture, expectConsoleErrors, getRecordedTimeline, getRecordedEvents, getRecordedCalls, clearRecordings } from './fixtures';
import type { RecordedTimelineEntry } from './fixtures';
import type { Page } from '@playwright/test';

// emit() (SPEC §12.5) and before-callbacks (runBeforeCallback / runBeforeCallbackEager):
//   - the on<Name> twin runs first WITH the detail, then the listeners with the same object;
//     the detail carries non-enumerable controller/element + enumerable eventContext() extras;
//     events bubble but are not composed (a composed row leaks out of a shadow root);
//   - a throwing twin is logged (console.error) and the DOM event still fires;
//   - before-callbacks: unset/undefined continue, false rejects, a value replaces, async is
//     awaited, a throw rejects + logs; the eager variant stays synchronous for a sync hook.
//
// Fixture: test/events.html (elements from test/interaction-fixtures.ts). Twins, hooks and the
// elements' own steps are recorded calls, listeners recorded events — read in order from the
// devkit timeline.

/** A timeline entry as one line: a call by its name, an event as "<name> on <where the listener sits>". */
const getStepLabel = (entry: RecordedTimelineEntry) => (entry.kind === 'call' ? entry.name : `${entry.name} on ${entry.currentTarget}`);
const steps = async (page: Page) => (await getRecordedTimeline(page)).map(getStepLabel);
/** What the listener on `currentTarget` recorded at dispatch time (test/events.html → mapDispatchFacts). */
const lastEvent = async (page: Page, currentTarget: string) => (await getRecordedEvents(page, { currentTarget })).at(-1);
const SHELL_SHADOW_ROOT = '[#document-fragment]';

test.beforeEach(async ({ page }) => {
  await loadFixture(page, 'events');
});

test.describe('emit()', () => {
  test('twin first with the detail, then listeners with the same object; bubbles, not composed', async ({ page }) => {
    await page.evaluate(() => (document.getElementById('emitter') as any).controller.fire('ping'));
    expect(await steps(page)).toEqual([
      "emit('ping')",
      'emitter.onPing',
      'ping on <fx-emitter#emitter>',
      'emitter.on(ping) listener',
      'ping on <div#parent>',
      'ping on [#document]',
    ]);
    expect(await lastEvent(page, '#emitter')).toMatchObject({
      name: 'ping',
      bubbles: true,
      composed: false,
      detail: {
        keys: ['count', 'emittedBy'],
        json: '{"count":1,"emittedBy":"emitter"}',
        isElementTarget: true,
        isController: true,
        controllerCount: 1,
        isTwinDetail: true,
      },
    });
  });

  test('a throwing twin is logged and the DOM event still fires', async ({ page, consoleErrors }) => {
    await page.evaluate(() => {
      (window as any).fixture.shouldTwinThrow = true;
      (document.getElementById('emitter') as any).controller.fire('ping');
    });
    expect(await steps(page)).toEqual([
      "emit('ping')",
      'emitter.onPing',
      'console.error',
      'ping on <fx-emitter#emitter>',
      'emitter.on(ping) listener',
      'ping on <div#parent>',
      'ping on [#document]',
    ]);
    const errors = await getRecordedCalls<[string]>(page, 'console.error');
    expect(errors[0].args[0]).toContain('fixture: onPing twin threw');
    await expectConsoleErrors(consoleErrors, [/onPing handler threw/]);
  });

  test('a non-composed event stops at the outer shadow root; a composed one leaks out', async ({ page }) => {
    await page.evaluate(() => (document.getElementById('shell') as any).inner.controller.fire('ping'));
    expect(await steps(page)).toEqual(["emit('ping')", 'shell-inner.onPing', `ping on ${SHELL_SHADOW_ROOT}`]);

    await clearRecordings(page);
    await page.evaluate(() => (document.getElementById('shell') as any).inner.controller.fire('ping-wide'));
    expect(await steps(page)).toEqual([
      "emit('ping-wide')",
      'shell-inner.onPingWide',
      `ping-wide on ${SHELL_SHADOW_ROOT}`,
      'ping-wide on <fx-event-shell#shell>',
      'ping-wide on [#document]',
    ]);
    expect((await lastEvent(page, SHELL_SHADOW_ROOT))!.composed).toBe(true);
  });

  test("the emitter's own shadow button fires through the same path", async ({ page }) => {
    await page.locator('#emitter').getByRole('button', { name: 'emit ping', exact: true }).click();
    const s = await steps(page);
    expect(s).toContain('emitter.onPing');
    expect(s).toContain('ping on [#document]');
  });
});

test.describe('before-callbacks', () => {
  const label = (page: Page, id: string) => page.locator(`#guarded li[data-id="${id}"] .lbl`);

  /** Install a beforeRenameCallback (by mode, test/events.html), forget the timeline, then rename('alpha'). */
  const rename = async (page: Page, mode: string) => {
    await page.evaluate((mode) => (window as any).fixture.setRenameMode(mode), mode);
    await clearRecordings(page);
    return page.evaluate(() => (document.getElementById('guarded') as any).rename('alpha') as Promise<boolean>);
  };

  test('unset / undefined continue; false rejects; a value replaces', async ({ page }) => {
    expect(await rename(page, 'unset')).toBe(true);
    await expect(label(page, 'alpha')).toHaveText('Alpha #1');

    expect(await rename(page, 'undefined')).toBe(true);
    expect(await steps(page)).toEqual(['rename()', 'beforeRenameCallback', 'renamed', 'item-rename on <fx-guarded#guarded>']);
    await expect(label(page, 'alpha')).toHaveText('Alpha #2');

    expect(await rename(page, 'false')).toBe(false);
    expect(await steps(page)).toEqual(['rename()', 'beforeRenameCallback']);
    await expect(label(page, 'alpha')).toHaveText('Alpha #2');

    expect(await rename(page, 'string')).toBe(true);
    expect(await steps(page)).toEqual(['rename()', 'beforeRenameCallback', 'renamed', 'item-rename on <fx-guarded#guarded>']);
    await expect(label(page, 'alpha')).toHaveText('Approved name');
    // ctx carries the element (withContext).
    expect((await getRecordedCalls(page, 'beforeRenameCallback'))[0].args).toEqual([true]);
  });

  test('async hooks are awaited; a throw rejects and is logged', async ({ page, consoleErrors }) => {
    expect(await rename(page, 'async-string')).toBe(true);
    await expect(label(page, 'alpha')).toHaveText('Checked name');

    expect(await rename(page, 'throw')).toBe(false);
    expect(await steps(page)).toEqual(['rename()', 'beforeRenameCallback', 'console.error']);
    const errors = await getRecordedCalls<[string]>(page, 'console.error');
    expect(errors[0].args[0]).toContain('fixture: beforeRenameCallback threw');
    await expectConsoleErrors(consoleErrors, [/beforeRenameCallback threw/]);
  });

  test('runBeforeCallbackEager: sync hook selects in the same tick, async one later', async ({ page }) => {
    /** select(id) with a hook by mode (test/events.html) on a fresh timeline; returns selectedId read synchronously right after select(). */
    const select = async (mode: string, id: string) => {
      await page.evaluate((mode) => (window as any).fixture.setSelectMode(mode), mode);
      await clearRecordings(page);
      return page.evaluate((id) => {
        const el = document.getElementById('guarded') as any;
        el.select(id);
        return el.selectedId as string | null;
      }, id);
    };
    const selected = (page: Page) => page.locator('#guarded li[aria-selected="true"]');

    expect(await select('sync-undefined', 'beta')).toBe('beta');
    expect(await select('sync-redirect', 'alpha')).toBe('gamma');
    await expect(selected(page)).toHaveAttribute('data-id', 'gamma');

    expect(await select('async-undefined', 'alpha')).toBe('gamma'); // not yet
    expect(await steps(page)).toEqual(['select()', 'deferred']);
    await expect(selected(page)).toHaveAttribute('data-id', 'alpha');
    expect(await steps(page)).toEqual(['select()', 'deferred', 'selected', 'item-select on <fx-guarded#guarded>']);

    expect(await select('sync-false', 'beta')).toBe('alpha');
    expect(await steps(page)).toEqual(['select()', 'selection rejected']);
    await expect(selected(page)).toHaveAttribute('data-id', 'alpha');
  });
});
