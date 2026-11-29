import { test, expect, loadFixture, expectUnchanged, getRecordedCalls, getRecordedEvents, getRecordedTimeline } from './fixtures';
import type { Page } from './fixtures';

// The BlissElement lifecycle (SPEC §6.3 / §6.5): first build reinit → connect →
// ready (onReady twin, ready event, whenReady(), [ready], :state(ready)) on the
// microtask; reinit vs update afterwards; defer / release() / removing `defer`,
// latched; DOM moves re-activate without rebuilding, detached config applies
// before connect; removedCallback only after a real removal; destroy() is final
// and idempotent; a throwing reinit() is rethrown, owed and retried, with no
// connect()/ready before a successful build.
//
// Every <fx-lifecycle> hook is a recorded call (named after the hook), the ready event a
// recorded event — one timeline; `act()` clears it, so `hooks()` lists what one action caused,
// in order (an event as `<name> event`).
// "Nothing more happens" is expectUnchanged over the hook list (it outlasts core's one-frame
// removal check and any microtask flush).
//
// Fixture: test/lifecycle.html (element in test/lifecycle-fixtures.ts)

const PAGE = 'lifecycle';
const FIRST_BUILD = ['reinit', 'connect', 'onReady twin', 'ready event', 'whenReady()'];

test.beforeEach(async ({ page }) => {
  await loadFixture(page, PAGE);
});

/**
 * Clear the recordings, then run `body` — an async function body with `$` (a card by id,
 * attached or not; else getElementById),
 * `makeCard` and the `#stage` container in scope. Returns what it returns.
 */
async function act<R = unknown>(page: Page, body: string): Promise<R> {
  return page.evaluate(async (body) => {
    const AsyncFn = Object.getPrototypeOf(async () => {}).constructor;
    const w = window as any;
    // Emptied in the same task as the action (not a clearRecordings round trip before it): a hook
    // the previous action left pending — removedCallback runs a frame after a remove — would land
    // in the gap and count as this action's.
    w.fixture.events.length = 0;
    w.fixture.calls.length = 0;
    const $ = (id: string) => w.fixture.cards.get(id) ?? document.getElementById(id);
    return new AsyncFn('$', 'makeCard', 'stage', body)($, w.fixture.makeCard, $('stage'));
  }, body) as Promise<R>;
}

/** What the last action caused, in order: hook calls by name, events as `<name> event`. */
const hooks = async (page: Page) => (await getRecordedTimeline(page)).map((entry) => (entry.kind === 'event' ? `${entry.name} event` : entry.name));

/** The detail recorded with the first call of `hook` (args: element id, detail). */
const hookDetail = async (page: Page, hook: string) => (await getRecordedCalls(page, hook))[0]?.args[1];

const state = (page: Page, id: string) =>
  page.evaluate((id) => {
    const el = document.getElementById(id) as any;
    return { isReady: el.isReady, isDestroyed: el.isDestroyed, builds: el.builds, connects: el.connects };
  }, id);

test('reinit → connect → ready (event, twin, whenReady) on the microtask; reinit vs update', async ({ page }) => {
  const ready = await act<{ sync: boolean; microtask: boolean }>(
    page,
    `const el = makeCard('c1');
     stage.append(el);
     const sync = el.isReady;
     const microtask = await Promise.resolve().then(() => el.isReady);
     return { sync, microtask };`,
  );
  expect(ready).toEqual({ sync: false, microtask: true });
  await expect.poll(() => hooks(page)).toEqual(FIRST_BUILD);
  expect((await getRecordedEvents(page, 'ready'))[0].detail).toBe('detail.element === el: true');

  const el = page.locator('#c1');
  await expect(el).toHaveAttribute('ready', '');
  expect(await el.evaluate((n) => n.matches(':state(ready)'))).toBe(true);

  await act(page, "const el = $('c1'); el.label = 'Rebuilt'; await el.whenSettled();");
  expect(await hooks(page)).toEqual(['reinit']);
  await act(page, "const el = $('c1'); el.accent = 'green'; await el.whenSettled();");
  expect(await hooks(page)).toEqual(['update']);
  await act(page, "const el = $('c1'); el.batch(() => { el.label = 'Both'; el.accent = 'amber'; });");
  expect(await hooks(page)).toEqual(['reinit']); // the rebuild absorbs the update
});

test('defer holds the first build; release() builds once with everything; latched', async ({ page }) => {
  await act(
    page,
    `const el = makeCard('c2');
     el.shouldDefer = true;
     stage.append(el);
     el.label = 'Configured';
     el.accent = 'green';
     // (whenSettled() would wait for release — the held flush is still pending.)
     await new Promise((r) => requestAnimationFrame(() => r()));`,
  );
  expect(await hooks(page)).toEqual([]); // nothing built while held
  expect((await state(page, 'c2')).isReady).toBe(false);

  await act(page, "$('c2').release();");
  await expect.poll(() => hooks(page)).toEqual(FIRST_BUILD);
  expect(await hookDetail(page, 'reinit')).toBe('label="Configured"');

  await act(page, "const el = $('c2'); el.shouldDefer = true; el.batch(() => { el.label = 'Again'; });");
  expect(await hooks(page)).toEqual(['reinit']); // defer no longer holds
});

test('removing the defer attribute releases too', async ({ page }) => {
  await act(page, "const el = makeCard('c3'); el.shouldDefer = true; stage.append(el); await new Promise((r) => requestAnimationFrame(() => r()));");
  expect(await hooks(page)).toEqual([]);
  await act(page, "$('c3').removeAttribute('defer');");
  await expect.poll(() => hooks(page)).toEqual(FIRST_BUILD);
});

test('moves re-activate without rebuilding; detached config applies before connect', async ({ page }) => {
  await act(page, "const el = makeCard('c4', { label: 'Move me' }); $('box-a').insertBefore(el, $('neighbour')); await el.whenReady();");
  const transient = () =>
    page.evaluate(() => {
      const root = document.getElementById('c4')!.shadowRoot!;
      return { text: (root.querySelector('.lc-text') as HTMLInputElement).value, clicks: root.querySelector('.lc-click')!.textContent };
    });
  await page.locator('#c4 .lc-text').fill('hello');
  await page.locator('#c4 .lc-click').click();

  await act(page, "$('box-b').append($('c4'));"); // re-parent
  await expect.poll(() => hooks(page)).toEqual(['disconnect', 'connect']);
  await expect(page.locator('#box-b #c4')).toHaveCount(1);
  await act(page, "$('box-a').insertBefore($('c4'), $('neighbour'));"); // back, before the neighbour
  await act(page, "$('box-a').insertBefore($('c4'), $('neighbour').nextSibling);"); // reorder past it
  await expect.poll(() => hooks(page)).toEqual(['disconnect', 'connect']);
  expect(await transient()).toEqual({ text: 'hello', clicks: 'clicks: 1' });
  expect(await state(page, 'c4')).toMatchObject({ builds: 1 });

  await act(page, "const el = $('c4'); el.remove(); el.label = 'Changed while detached'; await Promise.resolve();");
  // The write is held while detached — no reinit (removedCallback may fire at the next frame).
  expect(await hooks(page)).not.toContain('reinit');
  await act(page, "const el = $('c4'); $('box-a').append(el); await el.whenSettled();");
  expect(await hooks(page)).toEqual(['reinit', 'connect']);
  expect(await hookDetail(page, 'reinit')).toBe('label="Changed while detached"');
  expect((await transient()).text).toBe(''); // a real rebuild resets it
});

test('removedCallback fires after a real removal, never on a synchronous move', async ({ page }) => {
  await act(page, "const el = makeCard('c5'); stage.append(el); await el.whenReady();");

  await act(page, "const el = $('c5'); stage.removeChild(el); stage.append(el);");
  // The removal check runs on the next frame and finds it connected: no removedCallback.
  expect(await expectUnchanged(() => hooks(page))).toEqual(['disconnect', 'connect']);

  await act(page, "$('c5').remove();");
  await expect.poll(() => hooks(page)).toEqual(['disconnect', 'removedCallback']);

  await act(page, "stage.append($('c5'));");
  await expect.poll(() => hooks(page)).toEqual(['connect']); // fresh activation, no reinit
  expect(await expectUnchanged(() => hooks(page))).toEqual(['connect']);
});

test('destroy() → disconnect → destroyCallback; idempotent; reconnect warns and stays inert', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
  await act(page, "const el = makeCard('c6', { label: 'Destroy me' }); stage.append(el); await el.whenReady();");

  await act(page, "$('c6').destroy();");
  expect(await hooks(page)).toEqual(['disconnect', 'destroyCallback']);
  expect((await state(page, 'c6')).isDestroyed).toBe(true);

  await act(page, "$('c6').destroy();");
  expect(await hooks(page)).toEqual([]); // idempotent

  const settled = await act<boolean>(page, "const el = $('c6'); el.label = 'Renamed'; await el.whenSettled(); return true;");
  expect(settled).toBe(true); // whenSettled() still resolves
  expect(await hooks(page)).toEqual([]);

  await act(page, "const el = $('c6'); el.remove(); stage.append(el);");
  expect(await expectUnchanged(() => hooks(page))).toEqual([]);
  await expect.poll(() => warnings.some((w) => w.includes('was destroyed'))).toBe(true);
});

test('a throwing reinit() is rethrown, owed, and retried; no connect() before a successful build', async ({ page, pageErrors }) => {
  await act(page, "const el = makeCard('c7', { label: 'Fragile' }); stage.append(el); await el.whenReady();");

  const caught = await act<string | null>(
    page,
    `const el = $('c7');
     el.shouldThrowNextReinit = true;
     try { el.batch(() => { el.label = 'Renamed'; }); return null; } catch (err) { return err.message; }`,
  );
  expect(caught).toBe('fixture: reinit() failed'); // rethrown to whoever flushed
  expect(await hooks(page)).toEqual(['reinit() threw']);
  expect(await page.evaluate(() => (document.getElementById('c7') as any).shouldThrowNextReinit)).toBe(false);

  await act(page, "const el = $('c7'); el.batch(() => { el.accent = 'green'; });"); // update-level change, but the owed rebuild wins
  expect(await hooks(page)).toEqual(['reinit']);

  // A failed FIRST build: no connect(), no ready, until a flush succeeds.
  await act(page, "stage.replaceChildren(); const el = makeCard('c8', { label: 'Fresh, armed' }); el.shouldThrowNextReinit = true; stage.append(el);");
  // c7's removedCallback comes a frame after its disconnect (late in WebKit) — wait for it, then hold still.
  await expect.poll(() => hooks(page)).toEqual(expect.arrayContaining(['reinit() threw', 'removedCallback']));
  const afterFresh = await expectUnchanged(() => hooks(page));
  expect(afterFresh).not.toContain('connect');
  expect(afterFresh).not.toContain('ready event');
  expect(await state(page, 'c8')).toMatchObject({ isReady: false, connects: 0 });

  await act(page, "$('c8').flush();");
  await expect.poll(() => hooks(page)).toEqual(FIRST_BUILD);

  // The connectedCallback throw is reported as an uncaught error — expected here.
  await expect.poll(() => pageErrors.some((e) => e.includes('fixture: reinit() failed'))).toBe(true);
  const rest = pageErrors.filter((e) => !e.includes('fixture: reinit() failed'));
  pageErrors.length = 0;
  pageErrors.push(...rest);
});
