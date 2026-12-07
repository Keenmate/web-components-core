import { test, expect, loadFixture, Page } from './fixtures';

/**
 * `createMessage()` (SPEC §12.36) in a real browser: where a floating message lands (placement, flip, matchWidth,
 * the screen cap, pinned), how each mode is dismissed, actions, and text vs element content. The behaviour without
 * layout is covered by `src/positioning/message.test.ts` (anchor() mocked there). Fixture: test/message.html.
 */
const PAGE = 'message';
const fx = <T = unknown>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([name, rest]) => (window as any).fixture[name as string](...(rest as unknown[])), [fn, args] as const) as Promise<T>;
const message = (page: Page) => page.locator('.fx__message:not(.fx__message--closing)');
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

test.beforeEach(async ({ page }) => {
  await loadFixture(page, PAGE);
});

test('floating: placed under the control at the placement, fades in', async ({ page }) => {
  await fx(page, 'floating');
  await fx(page, 'show', 'Only 3 items can be selected.', { placement: 'bottom-start', autoHideMs: 0 });
  await expect(message(page)).toHaveCSS('opacity', '1');
  const field = await box(page, '#field');
  const toast = (await message(page).boundingBox())!;
  expect(Math.round(toast.x)).toBe(Math.round(field.x));
  expect(Math.round(toast.y - (field.y + field.height))).toBe(8);
});

test('floating: flips to the other side when the preferred one has no room', async ({ page }) => {
  await fx(page, 'floating', { anchorId: 'low' });
  await fx(page, 'show', 'No room below.', { placement: 'bottom', autoHideMs: 0 });
  await expect(message(page)).toHaveCSS('opacity', '1');
  const field = await box(page, '#low');
  const toast = (await message(page).boundingBox())!;
  expect(toast.y + toast.height).toBeLessThanOrEqual(field.y);
});

test('floating matchWidth: min widens a short message to the control, exact wraps a long one to it', async ({ page }) => {
  const field = await box(page, '#field');
  await fx(page, 'floating', { matchWidth: 'min' });
  await fx(page, 'show', 'Hi', { autoHideMs: 0 });
  await expect(message(page)).toHaveCSS('opacity', '1');
  expect(Math.round((await message(page).boundingBox())!.width)).toBe(Math.round(field.width));

  await fx(page, 'floating', { matchWidth: 'exact' });
  await fx(page, 'show', 'A much longer message that would be far wider than the control it belongs to.', { autoHideMs: 0 });
  await expect(message(page)).toHaveCSS('opacity', '1');
  const toast = (await message(page).boundingBox())!;
  expect(Math.round(toast.width)).toBe(Math.round(field.width));
  expect(toast.height).toBeGreaterThan(30); // wrapped
});

test('floating: the width is capped to the space on screen (narrow viewport)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await fx(page, 'floating');
  await fx(page, 'show', 'Only 3 items can be selected in this field. Remove one of the selected fruits first, or ask an administrator to raise the limit.', { autoHideMs: 0 });
  await expect(message(page)).toHaveCSS('opacity', '1');
  const toast = (await message(page).boundingBox())!;
  expect(toast.width).toBeLessThanOrEqual(360 - 16 + 1); // 8px padding on each side
  expect(toast.x).toBeGreaterThanOrEqual(0);
  expect(toast.x + toast.width).toBeLessThanOrEqual(360);
});

test('floating pinned: --pinned instead of anchored (the component CSS puts it at the bottom)', async ({ page }) => {
  await fx(page, 'floating', { isPinned: true });
  await fx(page, 'show', 'Pinned over the sheet.', { autoHideMs: 0 });
  await expect(message(page)).toHaveClass(/fx__message--pinned/);
  const toast = (await message(page).boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(viewport.height - (toast.y + toast.height))).toBe(16);
});

test('floating: a tap dismisses and removes it after the exit animation; isDismissible false keeps it', async ({ page }) => {
  await fx(page, 'floating');
  await fx(page, 'show', 'Tap me', { autoHideMs: 0 });
  await expect(message(page)).toHaveCSS('opacity', '1');
  await message(page).click();
  await expect(page.locator('.fx__message')).toHaveCount(0);

  await fx(page, 'show', 'Stays', { autoHideMs: 0, isDismissible: false });
  await expect(message(page)).toHaveCSS('opacity', '1');
  await message(page).click();
  await expect(message(page)).toBeVisible();
  expect(await page.evaluate(() => (window as any).fixture.message.isShown)).toBe(true);
});

test('floating: autoHideMs hides it', async ({ page }) => {
  await fx(page, 'floating');
  await fx(page, 'show', 'Bye', { autoHideMs: 200 });
  await expect(message(page)).toHaveCount(1);
  await expect(page.locator('.fx__message')).toHaveCount(0);
});

test('inline: in the slot with a close button that removes it; isDismissible false has none', async ({ page }) => {
  await fx(page, 'inline');
  await fx(page, 'show', 'Some days are unavailable.', { variant: 'warning' });
  const strip = page.locator('#slot .fx__message');
  await expect(strip).toHaveClass(/fx__message--warning/);
  await expect(strip).toHaveClass(/fx__message--visible/);
  await page.locator('#slot .fx__message-close').click();
  await expect(page.locator('#slot .fx__message')).toHaveCount(0);

  await fx(page, 'show', 'No way out but an action.', { isDismissible: false });
  await expect(page.locator('#slot .fx__message-close')).toHaveCount(0);
});

test('actions: a click runs actionCallback with the item, then the message hides', async ({ page }) => {
  await fx(page, 'inline');
  await fx(page, 'show', 'Some days are unavailable.', {
    actions: [{ id: 'select-available', text: 'Select available dates' }, { action: 'clear', text: 'Clear' }],
  });
  await expect(page.locator('#slot .fx__message-action')).toHaveText(['Select available dates', 'Clear']);
  await page.locator('#slot .fx__message-action', { hasText: 'Select available dates' }).click();
  expect(await page.evaluate(() => (window as any).fixture.actions)).toEqual([{ action: 'custom', id: 'select-available', item: 'select-available' }]);
  await expect(page.locator('#slot .fx__message')).toHaveCount(0);
});

test('content: a string stays text (an HTML string shows its tags); an element is rich, its [data-action] runs the callback', async ({ page }) => {
  await fx(page, 'inline');
  await fx(page, 'show', '<b>Max</b> 7 nights');
  await expect(page.locator('#slot .fx__message-text')).toHaveText('<b>Max</b> 7 nights');
  await expect(page.locator('#slot .fx__message-text b')).toHaveCount(0);

  await fx(page, 'showElement', 'Keep <b>this</b>? <button type="button" data-action="custom" data-id="keep">Yes</button>');
  await expect(page.locator('#slot .fx__message-text b')).toHaveText('this');
  await page.locator('#slot [data-id="keep"]').click();
  expect(await page.evaluate(() => (window as any).fixture.actions)).toEqual([{ action: 'custom', id: 'keep', item: 'content' }]);
});
