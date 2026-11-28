import { test, expect, type Page, loadFixture, expectUnchanged, getRecordedTimeline } from './fixtures';

const PAGE = 'drag';

/**
 * The drag callbacks and list clicks the page recorded, in order: `start:<key>:<pointer type>`,
 * `over:shadow-inner` (a move whose hit target is the shadow root's #inner; other moves are
 * left out), `drop:<source key>-><target key>` / `drop:none`, `cancel`, `click:<key>`.
 */
const log = async (page: Page): Promise<string[]> =>
  (await getRecordedTimeline(page)).flatMap((entry) => {
    if (entry.kind === 'event') return [`click:${entry.detail}`];
    const args = entry.args as (string | null)[];
    switch (entry.name) {
      case 'beforeStartCallback':
        return [`start:${args[0]}:${args[1]}`];
      case 'onDragMove':
        return args[0] === '<div#inner>' ? ['over:shadow-inner'] : [];
      case 'onDrop':
        return [args[1] && args[1] !== args[0] ? `drop:${args[0]}->${args[1]}` : 'drop:none'];
      default:
        return ['cancel'];
    }
  });
const center = async (page: Page, selector: string) => {
  const b = (await page.locator(selector).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const order = (page: Page): Promise<string[]> => page.locator('#list li').evaluateAll((els) => els.slice(0, 5).map((e) => e.textContent ?? ''));

test.beforeEach(async ({ page }) => {
  await loadFixture(page, PAGE);
});

test('mouse: drag Item 0 onto Item 3 reorders; the drop is not also a click', async ({ page }) => {
  const from = await center(page, '#list li[data-key="Item 0"]');
  const to = await center(page, '#list li[data-key="Item 3"]');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await expect(page.locator('#list li.is-over')).toHaveText('Item 3');
  await page.mouse.up();
  expect(await order(page)).toEqual(['Item 1', 'Item 2', 'Item 3', 'Item 0', 'Item 4']);
  // The click the mouse-up produces is swallowed: nothing follows the drop.
  expect(await expectUnchanged(() => log(page))).toEqual(['start:Item 0:mouse', 'drop:Item 0->Item 3']);
});

test('mouse: a small wobble is a click, not a drag', async ({ page }) => {
  const from = await center(page, '#list li[data-key="Item 2"]');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 2, from.y + 1);
  await page.mouse.up();
  expect(await log(page)).toEqual(['click:Item 2']);
});

test('Escape cancels; holding at the bottom edge auto-scrolls the list; the hit test pierces shadow roots', async ({ page }) => {
  const from = await center(page, '#list li[data-key="Item 1"]');
  const box = (await page.locator('#list').boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 20, { steps: 3 });
  await page.mouse.move(from.x, box.y + box.height - 5, { steps: 3 });
  await expect.poll(() => page.locator('#list').evaluate((el) => el.scrollTop)).toBeGreaterThan(60);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const inner = await center(page, '#shadow');
  await page.mouse.move(inner.x, inner.y, { steps: 3 });
  await expect.poll(() => log(page)).toContain('over:shadow-inner');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect((await log(page)).at(-1)).toBe('cancel');
  expect(await order(page)).toEqual(['Item 0', 'Item 1', 'Item 2', 'Item 3', 'Item 4']);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  /** Raw touch events through CDP (Playwright has no touch drag); after a step, its `waitFor` (the state it leads to). */
  const touch = async (page: Page, steps: { type: 'touchStart' | 'touchMove' | 'touchEnd'; x?: number; y?: number; waitFor?: () => Promise<void> }[]) => {
    const cdp = await page.context().newCDPSession(page);
    for (const s of steps) {
      await cdp.send('Input.dispatchTouchEvent', { type: s.type, touchPoints: s.type === 'touchEnd' ? [] : [{ x: s.x!, y: s.y! }] });
      await s.waitFor?.();
    }
  };

  test('a long press then a move drags (the list does not scroll); a quick swipe scrolls instead', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'CDP touch events');
    const from = await center(page, '#list li[data-key="Item 0"]');
    const to = await center(page, '#list li[data-key="Item 2"]');
    const isOver = (key: string) => () => expect(page.locator('#list li.is-over')).toHaveText(key);
    await touch(page, [
      // the long press (longPressMs 300) starts the drag
      { type: 'touchStart', ...from, waitFor: () => expect.poll(() => log(page)).toEqual(['start:Item 0:touch']) },
      { type: 'touchMove', x: from.x, y: from.y + 15, waitFor: isOver('Item 1') }, // the edge of Item 0 / Item 1
      { type: 'touchMove', ...to, waitFor: isOver('Item 2') },
      { type: 'touchEnd' },
    ]);
    await expect.poll(() => log(page)).toContain('drop:Item 0->Item 2');
    expect((await log(page))[0]).toBe('start:Item 0:touch');
    expect(await page.locator('#list').evaluate((el) => el.scrollTop)).toBe(0);

    const before = (await log(page)).length;
    const a = await center(page, '#list li[data-key="Item 5"]');
    await touch(page, [
      { type: 'touchStart', ...a },
      { type: 'touchMove', x: a.x, y: a.y - 40 },
      { type: 'touchMove', x: a.x, y: a.y - 90 },
      { type: 'touchEnd' },
    ]);
    await expect.poll(() => page.locator('#list').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    // Past the long press (300 ms from the touchStart): the early move cancelled it — no drag.
    expect(await expectUnchanged(async () => (await log(page)).slice(before).filter((l) => l.startsWith('start')))).toEqual([]);
  });
});

test('observePageDrag: a file dragged over the page arms the zone; a drop disarms it', async ({ page }) => {
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['x'], 'a.txt', { type: 'text/plain' }));
    return d;
  });
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
  await page.dispatchEvent('body', 'dragover', { dataTransfer: dt });
  await expect(page.locator('#zone')).toHaveAttribute('drop-active', '');
  await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
  await expect(page.locator('#zone')).not.toHaveAttribute('drop-active', '');

  const text = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.setData('text/plain', 'hello');
    return d;
  });
  await page.dispatchEvent('body', 'dragenter', { dataTransfer: text }); // not files: never arms
  expect(await expectUnchanged(() => page.locator('#zone').getAttribute('drop-active'))).toBeNull();
});
