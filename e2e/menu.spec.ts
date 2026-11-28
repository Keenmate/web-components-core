import { test, expect, loadFixture, getRecordedTimeline, clearRecordings, expectUnchanged } from './fixtures';
import type { RecordedTimelineEntry } from './fixtures';
import type { Page } from '@playwright/test';

// /menu openMenu() (SPEC §12.13) on a minimal file list:
//   - context menu: role="menu", named divider, disabled (callback) + toggle (menuitemcheckbox)
//     items, danger class; a leaf closes the menu, then runs runAction (onClose "action"
//     → beforeActionCallback → built-in → twin → event);
//   - a toggle keeps the menu open and re-renders; Escape closes; beforeActionCallback vetoes;
//   - submenus: static children (nested 2 levels) + lazy getChildrenCallback (loading row);
//     outside-click dismisses;
//   - keyboard: Shift+F10 opens focused, Home/End/arrows (skip disabled, wrap), → / ← submenus,
//     item shortcut, Tab closes, focus returns to the (re-rendered) row;
//   - G21: the native contextmenu after a keyboard open is swallowed; a right-click still opens a menu;
//   - dropdown from a button: keyboard activation focuses the first item; hidden items omitted;
//   - theming: page-wide --km-menu-* and the per-instance private --_km-menu-* layer.
//
// Fixture: test/menu.html (<fx-files> from test/interaction-fixtures.ts). The fixture fits the
// viewport so nothing scrolls: an open menu closes on any page scroll (reason "scroll"). Hooks, the
// twin and the element's own steps are recorded calls, the `action` event a recorded event — read in
// order from the devkit timeline.

/** A timeline entry as one line: a call by its name, an event as "<name> event". */
const getStepLabel = (entry: RecordedTimelineEntry) => (entry.kind === 'call' ? entry.name : `${entry.name} event`);
const steps = async (page: Page) => (await getRecordedTimeline(page)).map(getStepLabel);
/** Every step labelled `step`, in order: a call's first argument, an event's recorded detail. */
const details = async (page: Page, step: string): Promise<any[]> =>
  (await getRecordedTimeline(page)).filter((e) => getStepLabel(e) === step).map((e) => (e.kind === 'call' ? e.args[0] : e.detail));

const files = (page: Page) => page.locator('#files');
const row = (page: Page, name: string) => files(page).locator(`li[data-name="${name}"]`);
const menus = (page: Page) => files(page).locator('.km-menu');
const item = (page: Page, text: string) => files(page).locator('.km-menu__item', { hasText: text });

test.beforeEach(async ({ page }) => {
  await loadFixture(page, 'menu');
});

test('context menu: roles, named divider, disabled + toggle items, a leaf runs the action', async ({ page }) => {
  await row(page, 'contract.docx').click({ button: 'right' });
  const root = menus(page).first();
  await expect(root).toBeVisible();
  await expect(root).toHaveAttribute('role', 'menu');
  await expect(root.locator('.km-menu__divider--named')).toHaveText('Danger zone');
  await expect(item(page, 'Archive')).toHaveAttribute('aria-disabled', 'true'); // locked file
  await expect(item(page, 'Pinned')).toHaveAttribute('role', 'menuitemcheckbox');
  await expect(item(page, 'Pinned')).toHaveAttribute('aria-checked', 'false');
  await expect(item(page, 'Delete')).toHaveClass(/km-menu__item--danger/);

  await item(page, 'Rename').click();
  await expect(menus(page)).toHaveCount(0);
  await expect.poll(() => steps(page)).toEqual([
    'openMenu()',
    'onClose',
    'beforeActionCallback',
    'built-in',
    'files.onAction',
    'action event',
  ]);
  expect(await details(page, 'onClose')).toEqual(['action']);
  await expect(row(page, 'renamed-contract.docx')).toHaveCount(1);
});

test('toggle keeps the menu open and re-renders; veto via beforeActionCallback', async ({ page }) => {
  await row(page, 'report.pdf').click({ button: 'right' });
  await item(page, 'Pinned').click();
  await expect(item(page, 'Pinned')).toHaveAttribute('aria-checked', 'true');
  await expect(menus(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menus(page)).toHaveCount(0);
  expect(await details(page, 'onClose')).toEqual(['escape']);

  await page.evaluate(() => ((window as any).fixture.shouldVetoDelete = true));
  await clearRecordings(page);
  await row(page, 'report.pdf').click({ button: 'right' });
  await item(page, 'Delete').click();
  await expect.poll(() => steps(page)).toEqual(['openMenu()', 'onClose', 'beforeActionCallback']);
  await expect(row(page, 'report.pdf')).toHaveCount(1);
});

test('submenus (static + lazy) and outside-click dismiss', async ({ page }) => {
  await row(page, 'report.pdf').click({ button: 'right' });
  await item(page, 'Share').hover();
  await expect(item(page, 'Copy link')).toBeVisible();
  await item(page, 'More').hover();
  await expect(item(page, 'QR code')).toBeVisible();
  await expect(menus(page)).toHaveCount(3);

  await item(page, 'Move to').hover();
  await expect(files(page).locator('.km-menu__loading')).toBeVisible();
  await expect(item(page, 'Archive 2025')).toBeVisible();
  await item(page, 'Archive 2025').click();
  await expect.poll(() => details(page, 'action event')).toHaveLength(1);
  expect((await details(page, 'action event'))[0]).toMatchObject({ id: 'move:Archive 2025', source: 'context-menu' });

  await clearRecordings(page);
  await row(page, 'report.pdf').click({ button: 'right' });
  await expect(menus(page)).toHaveCount(1);
  await page.mouse.click(600, 10); // outside, in view
  await expect(menus(page)).toHaveCount(0);
  expect(await details(page, 'onClose')).toEqual(['outside-click']);
});

test('keyboard: Shift+F10 opens with focus, arrows skip disabled, → / ← submenus, shortcut, Tab closes', async ({ page }) => {
  await row(page, 'contract.docx').focus();
  await page.keyboard.press('Shift+F10');
  await expect(item(page, 'Open')).toBeFocused();
  await page.keyboard.press('End');
  await expect(item(page, 'Delete')).toBeFocused();
  await page.keyboard.press('ArrowUp'); // Archive is disabled (locked) → skipped
  await expect(item(page, 'Move to')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item(page, 'Share')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(item(page, 'Copy link')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(item(page, 'Share')).toBeFocused();
  await expect(menus(page)).toHaveCount(1);
  await page.keyboard.press('Home');
  await expect(item(page, 'Open')).toBeFocused();
  await page.keyboard.press('ArrowUp'); // wraps
  await expect(item(page, 'Delete')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menus(page)).toHaveCount(0);
  expect(await details(page, 'onClose')).toEqual(['tab']);

  await row(page, 'budget.xlsx').focus();
  await page.keyboard.press('Shift+F10');
  await page.keyboard.press('F2'); // the Rename shortcut
  await expect(menus(page)).toHaveCount(0);
  await expect(row(page, 'renamed-budget.xlsx')).toBeFocused(); // focus returned to the row, kept across the re-render
});

test('the native contextmenu after a keyboard open is swallowed; a right-click still opens a menu (G21)', async ({ page, browserName }) => {
  // Record every native contextmenu at the window (capture: runs before openMenu's document listener).
  // A plain listener kept under window.fixture, not attachEventRecorder: the spec-side recorder
  // listens on document (no window, no capture phase) and records at dispatch time, while this needs
  // the window capture phase and defaultPrevented read once the dispatch is over.
  await page.evaluate(() => {
    const fixture = (window as any).fixture;
    fixture.nativeContextMenus = [];
    window.addEventListener('contextmenu', (e) => fixture.nativeContextMenus.push(e), true);
    document.getElementById('files')!.dataset.keepKeyDefault = '';
  });
  const native = () =>
    page.evaluate(() =>
      (window as any).fixture.nativeContextMenus.map((e: MouseEvent) => ({ button: e.button, isPrevented: e.defaultPrevented })),
    );

  for (const keys of ['Shift+F10', 'ContextMenu']) {
    await clearRecordings(page);
    await page.evaluate(() => ((window as any).fixture.nativeContextMenus.length = 0));
    await row(page, 'contract.docx').focus();
    await page.keyboard.press(keys);
    await expect(item(page, 'Open')).toBeFocused();
    if (browserName === 'chromium') {
      // Chromium raises it with button -1 (Shift+F10 on keydown, the ContextMenu key on keyup).
      await expect.poll(native).toEqual([{ button: -1, isPrevented: true }]);
    } else {
      // Playwright's Firefox and WebKit key input never reaches the platform's context-menu path: a pressed
      // Shift+F10 / ContextMenu key raises keydown / keyup only, no contextmenu (checked on a bare page, Firefox
      // 157 / WebKit 27.2; a right-click does raise one there). So raise the one a real keyboard open brings
      // (Gecko: button 0, no pointer press before it) at the row, whose own listener would re-open the menu.
      expect(await expectUnchanged(native)).toEqual([]);
      await row(page, 'contract.docx').evaluate((li) =>
        li.dispatchEvent(new MouseEvent('contextmenu', { button: 0, bubbles: true, cancelable: true, composed: true })),
      );
      expect(await native()).toEqual([{ button: 0, isPrevented: true }]);
    }
    expect(await steps(page)).toEqual(['openMenu()']); // the row's contextmenu listener never re-opened it
    await expect(menus(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(menus(page)).toHaveCount(0);
  }

  // A real right-click while the keyboard-opened menu is open: the component's next menu, at the pointer.
  await clearRecordings(page);
  await page.evaluate(() => ((window as any).fixture.nativeContextMenus.length = 0));
  await row(page, 'contract.docx').focus();
  await page.keyboard.press('Shift+F10');
  await expect(item(page, 'Open')).toBeFocused();
  await row(page, 'report.pdf').click({ button: 'right' });
  await expect(menus(page)).toHaveCount(1);
  await expect(item(page, 'Archive')).not.toHaveAttribute('aria-disabled', 'true'); // report.pdf's menu (not locked)
  expect((await native()).at(-1)).toEqual({ button: 2, isPrevented: true }); // prevented by the row's own listener
  expect(await steps(page)).toEqual(['openMenu()', 'onClose', 'openMenu()']);
});

test('dropdown from a button: keyboard activation focuses the first item; hidden item omitted', async ({ page }) => {
  const btn = files(page).locator('.do-actions');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(item(page, 'New file')).toBeFocused();
  await expect(item(page, 'Never shown')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(menus(page)).toHaveCount(0);
  await expect(btn).toBeFocused();
  await expect(row(page, 'new-4.txt')).toHaveCount(1);
  expect((await details(page, 'action event'))[0]).toMatchObject({ action: 'new-file', source: 'toolbar' });
});

test('theming: page-wide --km-menu-* and the per-instance private layer', async ({ page }) => {
  const bg = () => menus(page).first().evaluate((m) => getComputedStyle(m).backgroundColor);
  const open = async () => {
    await row(page, 'report.pdf').click({ button: 'right' });
    await expect(menus(page)).toHaveCount(1);
  };
  const close = async () => {
    await page.keyboard.press('Escape');
    await expect(menus(page)).toHaveCount(0);
  };
  await open();
  const base = await bg();
  await close();

  await page.evaluate(() => document.documentElement.classList.add('fx-menu-theme'));
  await open();
  expect(await bg()).toBe('rgb(255, 251, 235)'); // #fffbeb
  await expect(menus(page).first()).toHaveCSS('border-radius', '12px');
  await close();

  await page.evaluate(() => document.getElementById('files')!.classList.add('fx-instance-theme'));
  await open();
  expect(await bg()).toBe('rgb(236, 254, 255)'); // #ecfeff — instance beats the page layer
  await close();

  await page.evaluate(() => {
    document.getElementById('files')!.classList.remove('fx-instance-theme');
    document.documentElement.classList.remove('fx-menu-theme');
  });
  await open();
  expect(await bg()).toBe(base);
});
