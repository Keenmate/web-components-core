import { test, expect, type Page, loadFixture } from './fixtures';

const PAGE = 'virtual-window';

interface VW {
  range: { start: number; end: number };
  scrollToIndex(i: number, o?: object): void;
  indexAt(y: number): number;
}
const vw = <T>(page: Page, fn: (v: VW) => T): Promise<T> =>
  page.evaluate(`(${fn.toString()})(window.fixture.vw)`) as Promise<T>;
const rowCount = (page: Page): Promise<number> => page.locator('#list .row').count();

test.beforeEach(async ({ page }) => {
  await loadFixture(page, PAGE);
  await expect(page.locator('#list .row').first()).toHaveText('Row 0');
});

test('10 000 rows: only the visible ones + overscan are in the DOM; the scroll height is the full list', async ({ page }) => {
  expect(await rowCount(page)).toBeLessThan(25);
  const scrollHeight = await page.locator('#list').evaluate((el) => el.scrollHeight);
  expect(scrollHeight).toBe(40 + 10000 * 24); // header + spacer
});

test('wheel scrolling renders the rows under the viewport, positioned where they belong', async ({ page }) => {
  await page.locator('#list').hover();
  // 500 rows down in notches of 10 rows: Firefox scrolls at most one page (≈ the list's height, 268px here)
  // per wheel event, whatever its delta — a single 12 000px wheel moves it 268px (Chromium / WebKit: 12 000).
  for (let notch = 0; notch < 50; notch++) await page.mouse.wheel(0, 24 * 10);
  await expect.poll(() => vw(page, (v) => v.range.start)).toBeGreaterThan(400);
  // the wheel scroll has landed (Firefox / WebKit animate it): 50 notches × 240px, each under Firefox's one-page cap
  await expect.poll(() => page.locator('#list').evaluate((el) => el.scrollTop)).toBe(50 * 24 * 10);
  const check = await page.locator('#list').evaluate((list) => {
    const box = list.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + 20, box.top + 150) as HTMLElement;
    return { text: hit.textContent, index: Number(hit.dataset.index), at: (window as any).fixture.vw.indexAt(box.top + 150) };
  });
  expect(check.text).toBe(`Row ${check.index}`);
  expect(check.at).toBe(check.index); // indexAt agrees with what is painted there
  expect(await page.evaluate(() => window.scrollY)).toBe(0); // only the list scrolled
});

test('scrollToIndex: the row lands below the sticky header; nearest leaves a visible row alone', async ({ page }) => {
  await vw(page, (v) => v.scrollToIndex(5000, { block: 'start' }));
  const row = page.locator('#list .row[data-index="5000"]');
  await expect(row).toBeVisible();
  const [rowTop, headBottom] = await Promise.all([
    row.evaluate((el) => el.getBoundingClientRect().top),
    page.locator('#list .head').evaluate((el) => el.getBoundingClientRect().bottom),
  ]);
  expect(Math.abs(rowTop - headBottom)).toBeLessThan(1);
  const before = await page.locator('#list').evaluate((el) => el.scrollTop);
  await vw(page, (v) => v.scrollToIndex(5002));
  expect(await page.locator('#list').evaluate((el) => el.scrollTop)).toBe(before);
});

test('a taller viewport renders more rows (resize watch)', async ({ page }) => {
  const before = await rowCount(page);
  await page.locator('#list').evaluate((el) => (el.style.height = '600px'));
  await expect.poll(() => rowCount(page)).toBeGreaterThan(before + 10);
});
