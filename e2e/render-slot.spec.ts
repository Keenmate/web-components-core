import { test, expect, loadFixture } from './fixtures';

test('memoized repaints keep a focused custom input; a new key re-runs the hook; false hides; null draws the default', async ({ page }) => {
  await loadFixture(page, 'render-slot');
  await page.locator('#inner').fill('typed');
  await page.evaluate(() => {
    (window as any).fixture.paint();
    (window as any).fixture.paint();
  });
  await expect(page.locator('#inner')).toBeFocused();
  await expect(page.locator('#inner')).toHaveValue('typed');
  await expect(page.locator('#calls')).toHaveText('1');

  await page.evaluate(() => (window as any).fixture.set('custom', 2)); // new key, same HTML: hook runs, DOM kept
  await expect(page.locator('#calls')).toHaveText('2');
  await expect(page.locator('#inner')).toHaveValue('typed');

  await page.evaluate(() => (window as any).fixture.set('hide', 2));
  await expect(page.locator('#slot')).toBeHidden();
  await page.evaluate(() => (window as any).fixture.set('default', 2));
  await expect(page.locator('#slot')).toHaveText('default text');
});
