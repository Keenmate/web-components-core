import { test, expect, type Page, loadFixture, attachEventRecorder, getRecordedEvents, expectUnchanged } from './fixtures';

const PAGE = 'keep-scroll';

const scrollTop = (page: Page, id: string): Promise<number> =>
  page.locator(`#${id}`).evaluate((el) => (el as unknown as { list: HTMLElement }).list.scrollTop);

test('a DOM move resets a scroller in Chromium; keepScrollAcrossMove puts it back', async ({ page }) => {
  await loadFixture(page, PAGE);
  await attachEventRecorder(page.locator('#kept .list'), ['scroll'], { shouldPrintToLog: false });
  for (const id of ['kept', 'plain']) {
    await page.locator(`#${id}`).evaluate((el) => {
      (el as unknown as { list: HTMLElement }).list.scrollTop = 600;
    });
  }
  await expect.poll(() => scrollTop(page, 'kept')).toBe(600);
  // keepScrollAcrossMove records the offset from the scroll event (its capture listener runs before ours)
  await expect.poll(async () => (await getRecordedEvents(page, 'scroll')).length).toBeGreaterThan(0);
  await page.evaluate(() => {
    const b = document.getElementById('b')!;
    b.append(document.getElementById('kept')!, document.getElementById('plain')!);
  });
  expect(await scrollTop(page, 'plain')).toBe(0); // the problem
  expect(await scrollTop(page, 'kept')).toBe(600); // the fix
  expect(await expectUnchanged(() => scrollTop(page, 'kept'))).toBe(600); // and the next frame's restore keeps it
});
