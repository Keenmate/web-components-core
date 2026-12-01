import { test, expect, loadFixture, getRecordedCalls, getRecordedEvents } from './fixtures';
import type { Page } from './fixtures';

/**
 * Form association, disabled state, validity (SPEC §6.4 / §6.6) on a real
 * form-associated BlissElement.
 *
 * Covered:
 *   - FO01 el.form honours form="id"; light-DOM hidden inputs submit (inside + form="id"
 *     outside); the component's own formResetCallback; delegated change sees target.form
 *   - FO02 isDisabled reflects; a disabled <fieldset> never writes isDisabled;
 *     disabledChanged fires only on effective flips; a disabled field drops out of FormData;
 *     a non-reflecting isDisabled on a form-associated class warns once per class
 *   - FO03 setFormatError marks :invalid / customError and blocks submit unless novalidate;
 *     message from Error / string / explicit / fallback; a foreign anchor is rejected (warn);
 *     null clears; a non-form-associated element answers "no constraint" and el.form === null
 *     even inside a <form>
 *   - FO04 labels: a <label for> / wrapping-label click focuses the validity anchor (a button anchor is
 *     clicked once); the anchor is named after the host (aria-labelledby > aria-label > labels) and
 *     keeps its own name when unlabelled; a label added / removed later is re-read on focus;
 *     a disabled host ignores the label click; a component rendering the name itself (labelChanged) gets
 *     every change and its own default back when the label goes; a card anchor (<div>) hands focus + name to its
 *     file input (label click opens the file chooser; own aria-labelledby set aside / restored); a re-rendered
 *     anchor: no "anchor rejected" warning, the new control named again; all of it without a <form> around
 *
 * Fixture: test/forms.html
 */

const PAGE = 'forms';

type Field = HTMLElement & {
  form: HTMLFormElement | null;
  isDisabled: boolean;
  inner?: HTMLInputElement;
  hiddenInput?: HTMLInputElement;
  disabledState: { isFormDisabled: boolean; isEffectivelyDisabled: boolean };
  validity?: ValidityState;
  validationMessage: string;
  willValidate: boolean;
  checkValidity(): boolean;
  reportValidity(): boolean;
  testSetFormatError(error: unknown, message?: string, anchor?: 'inner' | 'foreign'): void;
  whenSettled(): Promise<void>;
};
type Fx = { entries(form: HTMLFormElement): string; createBad(): string[]; captureConsole(fn: () => void): Array<{ level: string; text: string }> };

/** The recorded submit / change / invalid events, in order, as `<name> <what the page recorded>`. */
const events = async (page: Page) => (await getRecordedEvents<string>(page)).map((event) => `${event.name} ${event.detail}`);
/** The field's recorded disabledChanged / formResetCallback calls, in order. */
const fieldHooks = async (page: Page, id: string) =>
  (await getRecordedCalls<[string, unknown]>(page))
    .filter((call) => call.args[0] === id)
    .map((call) => (call.name === 'disabledChanged' ? `disabledChanged(${call.args[1]})` : `${call.name} → ${JSON.stringify(call.args[1])}`));
const formData = (page: Page, formId: string) =>
  page.evaluate((id) => (window as any).fixture.fx.entries(document.getElementById(id) as HTMLFormElement), formId);
const inner = (page: Page, id: string) => page.locator(`#${id} .inner`);

test.beforeEach(async ({ page }) => {
  await loadFixture(page, PAGE);
});

test('FO01: el.form honours form="id"; light-DOM hidden inputs submit; reset; delegated change', async ({ page }) => {
  const forms = await page.evaluate(() =>
    ['f1-in', 'f1-out'].map((id) => {
      const el = document.getElementById(id) as unknown as Field;
      return [el.form?.id ?? null, el.closest('form')?.id ?? null];
    }),
  );
  expect(forms).toEqual([['f1', 'f1'], ['f1', null]]);

  await page.locator('#f1-submit').click();
  expect(await events(page)).toContain('submit #f1 [["qty","3"],["note","hi"],["extra","7"]]');

  // Type into the inside field: change bubbles to the form, e.target.form resolves.
  await inner(page, 'f1-in').fill('42');
  await inner(page, 'f1-out').fill('8');
  expect(await events(page)).toEqual(expect.arrayContaining(['change #f1-in in #f1 · target.form #f1', 'change #f1-out outside · target.form #f1']));
  await page.locator('#f1-submit').click();
  expect((await events(page)).at(-1)).toBe('submit #f1 [["qty","42"],["note","hi"],["extra","8"]]');

  await page.locator('#f1-reset').click();
  expect([await fieldHooks(page, 'f1-in'), await fieldHooks(page, 'f1-out')]).toEqual([
    ['formResetCallback → "3"'],
    ['formResetCallback → "7"'],
  ]);
  await expect(inner(page, 'f1-in')).toHaveValue('3');
  expect(await formData(page, 'f1')).toBe('[["qty","3"],["note","hi"],["extra","7"]]');
});

test('FO02: isDisabled reflects; fieldset never writes isDisabled; disabledChanged only on flips', async ({ page }) => {
  const state = async () => ({
    ...(await page.evaluate(() => {
      const el = document.getElementById('f2-el') as unknown as Field;
      return {
        isDisabled: el.isDisabled,
        attr: el.hasAttribute('disabled'),
        ...el.disabledState,
        matchesDisabled: el.matches(':disabled'),
      };
    })),
    hooks: await fieldHooks(page, 'f2-el'),
  });
  const act = (fn: string) =>
    page.evaluate(async (f) => {
      const el = document.getElementById('f2-el') as unknown as Field;
      const fs = document.getElementById('f2-fs') as HTMLFieldSetElement;
      if (f === 'prop') el.isDisabled = !el.isDisabled;
      if (f === 'attr') el.toggleAttribute('disabled');
      if (f === 'fs') fs.disabled = !fs.disabled;
      await el.whenSettled();
    }, fn);

  expect(await state()).toMatchObject({ isDisabled: false, isEffectivelyDisabled: false });
  expect(await formData(page, 'f2')).toBe('[["qty","2"]]');

  await act('prop');
  expect(await state()).toEqual({ isDisabled: true, attr: true, isFormDisabled: false, isEffectivelyDisabled: true, matchesDisabled: true, hooks: ['disabledChanged(true)'] });
  expect(await formData(page, 'f2')).toBe('[]');

  await act('fs'); // fieldset on while own attribute on → no flip
  expect(await state()).toMatchObject({ isFormDisabled: true, isEffectivelyDisabled: true });
  await act('prop'); // own off, fieldset still on → no flip; fieldset never wrote isDisabled
  expect(await state()).toEqual({ isDisabled: false, attr: false, isFormDisabled: true, isEffectivelyDisabled: true, matchesDisabled: true, hooks: ['disabledChanged(true)'] });

  await act('fs'); // fieldset off → flip to enabled
  expect((await state()).hooks).toEqual(['disabledChanged(true)', 'disabledChanged(false)']);
  expect(await formData(page, 'f2')).toBe('[["qty","2"]]');

  await act('attr'); // attribute path → el.isDisabled true
  expect(await state()).toMatchObject({ isDisabled: true, attr: true });
  expect((await state()).hooks).toHaveLength(3);

  const first = await page.evaluate(() => (window as any).fixture.fx.createBad());
  expect(first.join('\n')).toContain('must have shouldReflect:true on a form-associated element');
  expect(await page.evaluate(() => (window as any).fixture.fx.createBad())).toEqual([]); // checked once per class
});

test('FO03: setFormatError blocks submit unless novalidate; messages; null clears', async ({ page }) => {
  const v = (id: string) =>
    page.evaluate((i) => {
      const el = document.getElementById(i) as unknown as Field;
      return {
        valid: el.validity?.valid,
        customError: el.validity?.customError,
        message: el.validationMessage,
        invalid: el.matches(':invalid'),
        hidden: el.hiddenInput?.value,
      };
    }, id);
  const setErr = (args: [unknown, string?, ('inner' | 'foreign')?], captureWarn = false) =>
    page.evaluate(
      ([a, cap]) => {
        const { fx } = (window as unknown as { fixture: { fx: Fx } }).fixture;
        const el = document.getElementById('f3-el') as unknown as Field;
        const [kind, msg, anchor] = a as [string | null, string | undefined, 'inner' | 'foreign' | undefined];
        const err = kind === null ? null : kind === 'string' ? 'string error' : kind === 'object' ? {} : new Error('boom');
        if (!cap) {
          el.testSetFormatError(err, msg, anchor);
          return [];
        }
        return fx.captureConsole(() => el.testSetFormatError(err, msg, anchor)).filter((l) => l.level === 'warn').map((l) => l.text);
      },
      [args, captureWarn] as const,
    );

  expect(await v('f3-el')).toMatchObject({ valid: true, customError: false, invalid: false });

  await inner(page, 'f3-el').fill('abc');
  expect(await v('f3-el')).toEqual({ valid: false, customError: true, message: '"abc" is not a whole number', invalid: true, hidden: '' });

  await page.locator('#f3-submit').click();
  let ev = await events(page);
  expect(ev).toContain('invalid #f3-el ""abc" is not a whole number"');
  expect(ev.some((e) => e.startsWith('submit #f3 '))).toBe(false);

  await inner(page, 'f3-nvel').fill('abc');
  await page.locator('#f3-nv-submit').click();
  expect(await events(page)).toContain('submit #f3-nv [["qty",""]]');

  expect(await page.evaluate(() => (document.getElementById('f3-el') as unknown as Field).checkValidity())).toBe(false);

  await setErr(['string']);
  expect((await v('f3-el')).message).toBe('string error');
  await setErr(['error', 'Custom message']);
  expect((await v('f3-el')).message).toBe('Custom message');
  await setErr(['object']);
  expect((await v('f3-el')).message).toBe('The value is invalid.');
  const warns = await setErr(['error', undefined, 'foreign'], true);
  expect(warns.join('\n')).toContain('setFormatError: anchor rejected');
  expect((await v('f3-el')).message).toBe('boom');

  await setErr([null]);
  expect(await v('f3-el')).toMatchObject({ valid: true, customError: false, invalid: false });
  await page.locator('#f3-submit').click();
  ev = await events(page);
  expect(ev.at(-1)).toBe('submit #f3 [["qty",""]]');
});

test('FO03: not form-associated = no constraint; el.form is null even inside a <form>', async ({ page }) => {
  expect(
    await page.evaluate(() => {
      const el = document.getElementById('f3-plain') as unknown as Field;
      return {
        validity: el.validity,
        message: el.validationMessage,
        willValidate: el.willValidate,
        check: el.checkValidity(),
        report: el.reportValidity(),
        form: el.form,
        closest: el.closest('form')?.id,
      };
    }),
  ).toEqual({ validity: undefined, message: '', willValidate: false, check: true, report: true, form: null, closest: 'f3-plain-form' });
});

/** The focused element through open shadow roots, as `<tag>#<host id>.<class>`. */
const deepFocus = (page: Page) =>
  page.evaluate(() => {
    let a: Element | null = document.activeElement;
    let host = '';
    while (a?.shadowRoot?.activeElement) {
      host = a.id;
      a = a.shadowRoot.activeElement;
    }
    return a ? `${a.localName}#${host || a.id}.${(a as HTMLElement).className}` : null;
  });
/** The validity anchor's `aria-label`. */
const anchorName = (page: Page, id: string) =>
  page.evaluate((hostId) => {
    const host = document.getElementById(hostId)!;
    return { ariaLabel: host.shadowRoot!.querySelector('.inner, .pick')!.getAttribute('aria-label') };
  }, id);

test('FO04: a label click focuses the inner field; the field is named after the host label', async ({ page }) => {
  await page.click('#f4-for-label');
  expect(await deepFocus(page)).toBe('input#f4-for.inner');
  await page.getByText('Amount').click({ position: { x: 2, y: 2 } });
  expect(await deepFocus(page)).toBe('input#f4-wrap.inner');

  // The name a screen reader sees (role + accessible name) — native-like: aria-labelledby > aria-label > <label>s.
  await expect(page.getByRole('textbox', { name: 'Quantity', exact: true })).toHaveClass('inner');
  await expect(page.getByRole('textbox', { name: 'Amount', exact: true })).toHaveClass('inner');
  await expect(page.getByRole('textbox', { name: 'Ordered pieces', exact: true })).toHaveClass('inner');
  await expect(page.getByRole('textbox', { name: 'Spare parts', exact: true })).toHaveClass('inner');
  expect((await anchorName(page, 'f4-for')).ariaLabel).toBe('Quantity');
  expect((await anchorName(page, 'f4-lb')).ariaLabel).toBe('Ordered pieces');

  // Unlabelled: the component's own name stays (none on fx-field's input, "Choose files" on fx-pick's button).
  expect((await anchorName(page, 'f4-none')).ariaLabel).toBeNull();
  expect((await anchorName(page, 'f4-pick-none')).ariaLabel).toBe('Choose files');
});

test('FO04: a button anchor is activated once by its label; a disabled host ignores the label', async ({ page }) => {
  await page.click('#f4-pick-label');
  expect(await deepFocus(page)).toBe('button#f4-pick.pick');
  expect((await getRecordedCalls<[string]>(page)).filter((c) => c.name === 'pick').map((c) => c.args[0])).toEqual(['f4-pick']);
  // Labelled → the label replaces the button's own name, as a native <label for> on a <button> does.
  expect((await anchorName(page, 'f4-pick')).ariaLabel).toBe('Attachments');

  await page.click('#f4-dis-label');
  expect(await deepFocus(page)).not.toBe('input#f4-dis.inner');
});

test('FO04: a label added or removed after connect is picked up when the field takes focus', async ({ page }) => {
  await page.evaluate(() => {
    const label = document.createElement('label');
    label.htmlFor = 'f4-none';
    label.id = 'f4-late';
    label.textContent = 'Late label';
    document.getElementById('f4-none')!.before(label);
  });
  await page.click('#f4-late');
  expect(await deepFocus(page)).toBe('input#f4-none.inner');
  expect((await anchorName(page, 'f4-none')).ariaLabel).toBe('Late label');

  // Unlabelled again → the own name comes back (the button's "Choose files").
  await page.evaluate(() => document.getElementById('f4-pick-label')!.remove());
  await page.locator('#f4-pick .pick').focus();
  expect((await anchorName(page, 'f4-pick')).ariaLabel).toBe('Choose files');
});

test('FO04: labelChanged() — the component renders the name; core reports changes and never writes it', async ({ page }) => {
  expect((await anchorName(page, 'f4-own')).ariaLabel).toBe('Rendered by the component');
  await page.click('#f4-own-label');
  expect(await deepFocus(page)).toBe('input#f4-own.inner'); // the click forwarding stays core's

  // Label gone → null → the component's own default (core would have restored what it saw before — the label text).
  await page.evaluate(() => document.getElementById('f4-own-label')!.remove());
  await page.locator('#f4-none .inner').focus();
  await page.locator('#f4-own .inner').focus();
  expect((await anchorName(page, 'f4-own')).ariaLabel).toBe('Own default');

  // A host aria-label later → reported on the next focus.
  await page.evaluate(() => document.getElementById('f4-own')!.setAttribute('aria-label', 'Named later'));
  await page.locator('#f4-none .inner').focus();
  await page.locator('#f4-own .inner').focus();
  expect((await anchorName(page, 'f4-own')).ariaLabel).toBe('Named later');
});

test('FO04: a card anchor hands focus and name to its file input; a re-rendered card keeps validity and name', async ({ page }) => {
  const input = page.locator('#f4-card .inner');
  // Named by the host label — its own aria-labelledby (the prompt) set aside, else it would win.
  expect(await input.getAttribute('aria-label')).toBe('Contract scan');
  expect(await input.getAttribute('aria-labelledby')).toBeNull();

  // The label click focuses the file input and opens the picker (native <label for> on a file input).
  const chooser = page.waitForEvent('filechooser');
  await page.click('#f4-card-label');
  await chooser;
  expect(await deepFocus(page)).toBe('input#f4-card.inner');

  // A value change re-renders the card: the stale anchor isn't rejected (no warning), the new input is named again.
  const warnings = await page.evaluate(() =>
    (window as any).fixture.fx.captureConsole(() => (document.getElementById('f4-card') as any).refill()),
  );
  expect(warnings).toEqual([]);
  expect(await page.evaluate(() => (document.getElementById('f4-card') as any).validationMessage)).toBe('Add a file');
  expect(await input.getAttribute('aria-label')).toBe('Contract scan');

  // Unlabelled → its own aria-labelledby (the prompt) is back.
  await page.evaluate(() => document.getElementById('f4-card-label')!.remove());
  await input.focus();
  expect(await input.getAttribute('aria-label')).toBeNull();
  expect(await input.getAttribute('aria-labelledby')).toBe('prompt');
});

test('FO04: labels need no <form> — a standalone field is focused and named by its label', async ({ page }) => {
  expect(await page.evaluate(() => document.getElementById('f4-free')!.closest('form'))).toBeNull();
  await page.click('#f4-free-label');
  expect(await deepFocus(page)).toBe('input#f4-free.inner');
  await expect(page.getByRole('textbox', { name: 'Standalone', exact: true })).toHaveClass('inner');
});
