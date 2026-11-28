import { test, expect, type Page, loadFixture, attachClipboardRecorder, getClipboardText, getRecordedCalls } from './fixtures';

// The system clipboard is never touched (headless Chromium on Windows shares it): the devkit's clipboard
// recorder captures navigator.clipboard.writeText and execCommand('copy'), the page records which of the
// two copyText called, and a paste is a constructed ClipboardEvent.
const PAGE = 'clipboard';
const TEXT = 'row 1\tvalue\nrow 2\tvalue';
/** The clipboard writers copyText called, in order: `writeText` / `execCommand(<command>)`. */
const writers = async (page: Page): Promise<string[]> =>
  (await getRecordedCalls(page)).map((call) => (call.name === 'execCommand' ? `execCommand(${call.args[0]})` : call.name));

test.beforeEach(async ({ page }) => {
  await attachClipboardRecorder(page);
  await loadFixture(page, PAGE);
});

test('copyText through the Clipboard API', async ({ page }) => {
  await page.click('#copy');
  await expect(page.locator('#result')).toHaveText('true');
  expect(await writers(page)).toEqual(['writeText']);
  expect(await getClipboardText(page)).toBe(TEXT);
});

test('copyText falls back to a selected textarea + execCommand; focus comes back to the button', async ({ page }) => {
  await page.check('#break-api');
  await page.click('#copy');
  await expect(page.locator('#result')).toHaveText('true');
  expect(await writers(page)).toEqual(['writeText', 'execCommand(copy)']); // the API rejected, then the fallback
  expect(await getClipboardText(page)).toBe(TEXT); // the whole text was selected in the focused textarea
  await expect(page.locator('#copy')).toBeFocused();
  await expect(page.locator('textarea')).toHaveCount(0);
});

test('readPasteText from a paste event: text/plain, CRLF as LF', async ({ page }) => {
  await page.locator('#target').evaluate((input) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'a\r\nb');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#pasted')).toHaveText('"a\\nb"');
});
