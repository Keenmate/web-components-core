import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLabels,
  createLabelsView,
  formatLabel,
  formatNumber,
  getCollator,
  getDateFormat,
  getLabelFallbackKeys,
  resolveLocaleSettings,
  getMonthNames,
  getNumberSeparators,
  getPageLocale,
  getTimeFormat,
  getWeekdayNames,
  getWeekStartDay,
  observePageLocale,
  parseNumber,
  resolveLocale,
} from './index.js';
import { BlissElement } from '../element/bliss-element.js';
import { define } from '../element/define.js';
import { getLocaleRevision, publishLocaleHooks } from './page-locale.js';
import { captureConsole, cleanup, resetPageState } from '../testing/index.js';

const page = (): Record<string, unknown> => window.components as unknown as Record<string, unknown>;

afterEach(() => {
  cleanup();
  resetPageState();
  vi.restoreAllMocks();
});

describe('window.components.locale / .security', () => {
  it('non-enumerable accessors; assigning replaces with a frozen copy and notifies', () => {
    publishLocaleHooks();
    expect(Object.keys(window.components!)).not.toContain('locale');
    const heard = vi.fn();
    const stop = observePageLocale(heard);
    const mine = { locale: 'cs-CZ', labels: { 'web-x.buttons.ok': 'Dobře' } };
    page().locale = mine;
    expect(heard).toHaveBeenCalledTimes(1);
    const stored = getPageLocale()!;
    expect(stored).not.toBe(mine);
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored.labels)).toBe(true);
    expect(() => {
      'use strict';
      (stored.labels as Record<string, string>)['web-x.buttons.ok'] = 'x';
    }).toThrow();
    page().security = { shouldEscapeLabels: true };
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    page().locale = null;
    expect(heard).toHaveBeenCalledTimes(2);
    expect(getPageLocale()).toBeUndefined();
  });

  it('labels is one flat dictionary: non-strings dropped, nested per-tag objects warn + ignored', () => {
    const warn = captureConsole(['warn']);
    page().locale = { labels: { 'web-x.buttons.ok': 'OK', 'web-x.buttons.no': 3, 'web-x': { ok: 'x' }, 'app.title': 'App' } };
    expect(getPageLocale()?.labels).toEqual({ 'web-x.buttons.ok': 'OK', 'app.title': 'App' });
    expect(warn.records.some((r) => String(r.args.join(' ')).includes('ONE flat dictionary'))).toBe(true);
  });

  it('formatLabelCallback (renamed translateCallback) warns + is dropped; a bad translateCallback dropped', () => {
    const warn = captureConsole(['warn']);
    page().locale = { formatLabelCallback: () => 'x', translateCallback: 'nope' };
    expect(getPageLocale()).not.toHaveProperty('formatLabelCallback');
    expect(getPageLocale()?.translateCallback).toBeUndefined();
    expect(warn.records.some((r) => String(r.args.join(' ')).includes('now translateCallback'))).toBe(true);
  });

  it('a non-object is refused (kept)', () => {
    const log = captureConsole(['warn']);
    page().locale = { locale: 'de' };
    page().locale = 'de';
    expect(getPageLocale()?.locale).toBe('de');
    expect(log.lines('warn')).toEqual([expect.stringContaining('window.components.locale must be an object')]);
  });

  it('the browser languagechange event notifies', () => {
    const heard = vi.fn();
    const stop = observePageLocale(heard);
    const before = getLocaleRevision();
    window.dispatchEvent(new Event('languagechange'));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(getLocaleRevision()).toBe(before + 1);
    stop();
  });
});

describe('resolveLocale / resolveLocaleSettings', () => {
  it('instance → page → browser; auto / invalid fall through', () => {
    const log = captureConsole(['warn']);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('fr-FR');
    expect(resolveLocale()).toBe('fr-FR');
    page().locale = { locale: 'de-DE' };
    expect(resolveLocale('auto')).toBe('de-DE');
    expect(resolveLocale('en-us')).toBe('en-US');
    expect(resolveLocale('not a locale!!')).toBe('de-DE');
    expect(log.lines('warn')).toEqual([expect.stringContaining('invalid locale "not a locale!!"')]);
  });

  it('per key: instance → page → derived from the resolved locale', () => {
    page().locale = { locale: 'en-US', decimalSeparator: ',' };
    const s = resolveLocaleSettings({ locale: 'de-DE', weekStartDay: 0 });
    expect(s.locale).toBe('de-DE');
    expect(s.weekStartDay).toBe(0); // instance
    expect(s.decimalSeparator).toBe(','); // page (the user's preference)
    expect(s.thousandsSeparator).toBe('.'); // derived for de
    expect(s.dateFormat).toBe('DD.MM.YYYY');
    expect(s.timeFormat).toBe('24h');
    expect(resolveLocaleSettings({ locale: 'en-US', weekStartDay: 9 }).weekStartDay).toBe(0); // invalid → derived (US Sunday)
  });

  it('derivations from Intl', () => {
    expect(getDateFormat('en-US')).toBe('MM/DD/YYYY');
    expect(getDateFormat('de')).toBe('DD.MM.YYYY');
    expect(getTimeFormat('en-US')).toBe('12h');
    expect(getTimeFormat('cs')).toBe('24h');
    expect(getWeekStartDay('en-US')).toBe(0);
    expect(getWeekStartDay('cs-CZ')).toBe(1);
    expect(getNumberSeparators('en-US')).toEqual({ decimalSeparator: '.', thousandsSeparator: ',' });
    expect(getNumberSeparators('de-DE')).toEqual({ decimalSeparator: ',', thousandsSeparator: '.' });
    expect(getMonthNames('en-US')[0]).toBe('January');
    expect(getMonthNames('en-US', 'short')[11]).toBe('Dec');
    expect(getWeekdayNames('en-US')).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(getWeekdayNames('de', 'long')[1]).toBe('Montag');
  });
});

describe('getCollator', () => {
  it('sorts by the resolved locale: Czech "ch" after "h"', () => {
    const words = ['chata', 'hrad', 'cibule', 'ivan'];
    expect([...words].sort(getCollator('cs-CZ').compare)).toEqual(['cibule', 'hrad', 'chata', 'ivan']);
    expect([...words].sort(getCollator('en-US').compare)).toEqual(['chata', 'cibule', 'hrad', 'ivan']);
  });

  it('instance → page → browser, like formatNumber', () => {
    page().locale = { locale: 'cs-CZ' };
    expect(getCollator().resolvedOptions().locale).toMatch(/^cs/);
    expect(getCollator('auto').resolvedOptions().locale).toMatch(/^cs/);
    expect(getCollator(null).resolvedOptions().locale).toMatch(/^cs/);
    expect(getCollator('de-DE').resolvedOptions().locale).toMatch(/^de/);
  });

  it('numeric option: "item 2" before "item 10"', () => {
    expect(['item 10', 'item 2', 'item 1'].sort(getCollator('en-US', { numeric: true }).compare)).toEqual(['item 1', 'item 2', 'item 10']);
    expect(['item 10', 'item 2'].sort(getCollator('en-US').compare)).toEqual(['item 10', 'item 2']);
  });

  it('cached per resolved locale + options (key order irrelevant)', () => {
    const a = getCollator('cs-CZ', { numeric: true, sensitivity: 'base' });
    expect(getCollator('cs-cz', { sensitivity: 'base', numeric: true })).toBe(a);
    expect(getCollator('cs-CZ', { numeric: true, sensitivity: 'base', caseFirst: undefined })).toBe(a);
    expect(getCollator('cs-CZ', { numeric: true })).not.toBe(a);
    expect(getCollator('de-DE', { numeric: true, sensitivity: 'base' })).not.toBe(a);
    page().locale = { locale: 'cs-CZ' };
    expect(getCollator(undefined, { numeric: true, sensitivity: 'base' })).toBe(a);
  });

  it('never throws: an invalid locale falls through, invalid options are dropped (both warn)', () => {
    const warn = captureConsole(['warn']);
    page().locale = { locale: 'cs-CZ' };
    expect(getCollator('not a locale!!').resolvedOptions().locale).toMatch(/^cs/);
    const bad = getCollator('en-US', { sensitivity: 'nope' as Intl.CollatorOptions['sensitivity'] });
    expect(bad.resolvedOptions().sensitivity).toBe('variant');
    expect(warn.lines('warn')).toHaveLength(2);
  });
});

describe('formatNumber / parseNumber', () => {
  it('format swaps in the resolved separators', () => {
    expect(formatNumber(1234567.5, { locale: 'en-US' })).toBe('1,234,567.5');
    expect(formatNumber(1234.5, { locale: 'de-DE' })).toBe('1.234,5');
    page().locale = { thousandsSeparator: ' ', decimalSeparator: ',' };
    expect(formatNumber(1234.5, { locale: 'en-US', minimumFractionDigits: 2 })).toBe('1 234,50');
    expect(formatNumber(1234.5, { locale: 'en-US', shouldGroup: false })).toBe('1234,5');
    expect(formatNumber(Number.NaN)).toBe('');
  });

  it('parse with the resolved separators', () => {
    expect(parseNumber('1,234.5', { locale: 'en-US' })).toBe(1234.5);
    expect(parseNumber('1.234,5', { locale: 'de-DE' })).toBe(1234.5);
    expect(parseNumber('1 234,5', { locale: 'cs-CZ' })).toBe(1234.5);
    expect(parseNumber('1.5', { locale: 'cs-CZ' })).toBe(1.5); // '.' can't be a group in cs
    expect(parseNumber('−3,25', { locale: 'de-DE' })).toBe(-3.25);
    expect(parseNumber('', { locale: 'en-US' })).toBeNull();
    expect(parseNumber('12abc', { locale: 'en-US' })).toBeNull();
    expect(parseNumber('1,2,3.4.5', { locale: 'en-US' })).toBeNull();
  });

  it('a group separator only in a real group position — "1.5" in de is not 15', () => {
    expect(parseNumber('1.5', { locale: 'de-DE' })).toBeNull();
    expect(parseNumber('12.34', { locale: 'de-DE' })).toBeNull();
    expect(parseNumber('1,5', { locale: 'en-US' })).toBeNull();
    expect(parseNumber('1.234.567,89', { locale: 'de-DE' })).toBe(1234567.89);
    expect(parseNumber('1234,5', { locale: 'de-DE' })).toBe(1234.5);
    expect(parseNumber('12,34,567', { locale: 'en-IN' })).toBe(1234567); // Indian grouping
    expect(parseNumber('12 34', { locale: 'cs-CZ' })).toBeNull();
    expect(parseNumber('-1 234 567', { locale: 'cs-CZ' })).toBe(-1234567);
    expect(parseNumber(',5', { locale: 'de-DE' })).toBe(0.5);
    expect(parseNumber('1_000', { locale: 'en-US' })).toBeNull();
    expect(parseNumber('1,234,5', { locale: 'en-US' })).toBeNull();
  });

  it('parseNumberCallback: the element’s own → page-wide → core; undefined = next rule', () => {
    const log = captureConsole(['error']);
    const seen: unknown[] = [];
    page().locale = {
      parseNumberCallback: (ctx: { text: string; decimalSeparator: string; parseDefault(): number | null }) => {
        seen.push(ctx.decimalSeparator);
        return ctx.text === 'page' ? 7 : undefined;
      },
    } as never;
    expect(parseNumber('page', { locale: 'de-DE' })).toBe(7);
    expect(parseNumber('1,5', { locale: 'de-DE' })).toBe(1.5); // page callback said "not mine"
    expect(seen).toEqual([',', ',']);
    const own = (ctx: { text: string; parseDefault(): number | null }) => (ctx.text === 'page' ? null : (ctx.parseDefault() ?? 0) * 2);
    expect(parseNumber('page', { locale: 'de-DE', parseNumberCallback: own })).toBeNull(); // own wins, null = not a number
    expect(parseNumber('1,5', { locale: 'de-DE', parseNumberCallback: own })).toBe(3);
    const throwing = () => {
      throw new Error('boom');
    };
    expect(parseNumber('2,5', { locale: 'de-DE', parseNumberCallback: throwing })).toBe(2.5); // logged, next rule
    expect(log.lines('error')).toEqual([expect.stringContaining('parseNumberCallback threw for "2,5"')]);
  });

  it('a non-function page-wide parseNumberCallback is dropped', () => {
    const log = captureConsole(['warn']);
    page().locale = { parseNumberCallback: 'nope' } as never;
    expect((page().locale as { parseNumberCallback?: unknown }).parseNumberCallback).toBeUndefined();
    expect(log.lines('warn')).toEqual([expect.stringContaining('parseNumberCallback must be a function')]);
  });
});

describe('labels', () => {
  const DEFAULTS = { 'buttons.cancel': 'Cancel {name}', 'messages.empty': 'Nothing', 'labels.count': '{count} files' };
  const host = document.createElement('web-x');

  it('per key: instance → page-wide flat `<tag>.<key>` → English; "" is a deliberate empty label', () => {
    let own: Record<string, unknown> | null = { 'messages.empty': '' };
    const labels = createLabels(host, DEFAULTS, () => own);
    page().locale = { labels: { 'web-x.buttons.cancel': 'Zrušit {name}', 'web-x.labels.count': 42, 'buttons.cancel': 'no prefix' } };
    expect(labels.text('buttons.cancel', { name: 'a.txt' })).toBe('Zrušit a.txt');
    expect(labels.text('messages.empty')).toBe('');
    expect(labels.text('labels.count', { count: 3 })).toBe('3 files'); // non-string page value ignored
    own = null;
    expect(labels.all()).toEqual({ 'buttons.cancel': 'Zrušit {name}', 'messages.empty': 'Nothing', 'labels.count': '{count} files' });
  });

  it('the instance takes the short or the full key; the prefix is options.tag, not the element tag', () => {
    const own = { 'web-grid.buttons.cancel': 'Full {name}' };
    const labels = createLabels(document.createElement('my-grid'), DEFAULTS, () => own, { tag: 'web-grid' });
    expect(labels.text('buttons.cancel', { name: 'f' })).toBe('Full f');
    page().locale = { labels: { 'web-grid.messages.empty': 'Prázdné', 'my-grid.messages.empty': 'wrong' } };
    expect(labels.text('messages.empty')).toBe('Prázdné');
  });

  it('text never escapes; html escapes the values, or the whole label when shouldEscapeLabels', () => {
    const labels = createLabels(host, { add: '<b>Add</b> "{value}"' }, () => null);
    expect(labels.text('add', { value: '<i>' })).toBe('<b>Add</b> "<i>"');
    expect(labels.html('add', { value: '<i>' })).toBe('<b>Add</b> "&lt;i&gt;"');
    page().security = { shouldEscapeLabels: true };
    expect(labels.html('add', { value: '<i>' })).toBe('&lt;b&gt;Add&lt;/b&gt; &quot;&lt;i&gt;&quot;');
  });

  it('translateCallback gets the full key; null / a throw falls back to {name}; never asked for an instance key', () => {
    captureConsole(['error', 'warn']);
    const own = { 'messages.empty': 'Mine {n}' };
    const labels = createLabels(host, DEFAULTS, () => own, { getLocale: () => 'cs' });
    const callback = vi.fn((ctx: { component: string; key: string; template: string; params: Record<string, unknown>; locale: string }) =>
      ctx.key === 'web-x.labels.count'
        ? `${ctx.component}|${ctx.key}:${String(ctx.params.count)}@${ctx.locale}`
        : ctx.key === 'web-x.buttons.cancel'
          ? null
          : (() => { throw new Error('x'); })(),
    );
    page().locale = { translateCallback: callback };
    expect(labels.text('labels.count', { count: 2 })).toBe('web-x|web-x.labels.count:2@cs');
    expect(labels.text('buttons.cancel', { name: 'f' })).toBe('Cancel f'); // null = not mine
    expect(labels.text('messages.empty', { n: 1 })).toBe('Mine 1'); // the instance's own text
    expect(callback.mock.calls.map(([c]) => c.key)).toEqual(['web-x.labels.count', 'web-x.buttons.cancel']);
    expect(callback.mock.calls[1]![0].template).toBe('Cancel {name}');
  });

  it("the element's own translateCallback comes first (host.translateCallback or the option); null → the page's", () => {
    const el = Object.assign(document.createElement('web-x'), {
      translateCallback: vi.fn((ctx: { key: string }) => (ctx.key === 'web-x.labels.count' ? 'mine' : null)),
    });
    page().locale = { translateCallback: (ctx: { key: string }) => (ctx.key === 'web-x.buttons.cancel' ? 'page' : null) };
    const labels = createLabels(el, DEFAULTS, () => null);
    expect(labels.text('labels.count', { count: 1 })).toBe('mine');
    expect(labels.text('buttons.cancel', { name: 'f' })).toBe('page');
    page().locale = {};
    expect(labels.text('labels.count', { count: 1 })).toBe('mine'); // no page setup needed
    const viaOption = createLabels(host, DEFAULTS, () => null, { getTranslateCallback: () => () => 'opt' });
    expect(viaOption.text('buttons.cancel')).toBe('opt');
    const own = { 'buttons.cancel': 'Instance' };
    expect(createLabels(el, DEFAULTS, () => own).text('buttons.cancel')).toBe('Instance'); // instance labels win
  });

  it('host: null (a public engine without its element) — tag + own callback → page callback; instance labels never sent', () => {
    page().locale = {
      translateCallback: (ctx: { key: string }) => (ctx.key === 'web-x.buttons.cancel' ? 'page' : null),
    };
    const ownCb = vi.fn((ctx: { key: string; component: string }) => (ctx.key === 'web-x.labels.count' ? `mine ${ctx.component}` : null));
    const labels = createLabels(null, DEFAULTS, () => ({ 'messages.empty': 'Instance' }), { tag: 'web-x', getTranslateCallback: () => ownCb });
    expect(labels.text('labels.count', { count: 1 })).toBe('mine web-x');
    expect(labels.text('buttons.cancel', { name: 'f' })).toBe('page');
    expect(labels.text('messages.empty')).toBe('Instance');
    expect(ownCb).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'web-x.messages.empty' }));
  });

  it('createLabelsView: ctx.labels for a callback — text / html run the callbacks; no template / all', () => {
    page().locale = { translateCallback: (ctx: { key: string }) => (ctx.key === 'web-x.labels.count' ? '<b>{count}</b> souborů' : null) };
    const view = createLabelsView(createLabels(host, DEFAULTS, () => null, { tag: 'web-x' }));
    expect(view.text('labels.count', { count: 3 })).toBe('<b>{count}</b> souborů');
    expect(view.html('buttons.cancel', { name: '<i>Ann</i>' })).toContain('&lt;i&gt;Ann&lt;/i&gt;');
    expect(Object.keys(view).sort()).toEqual(['html', 'text']);
    expect(Object.isFrozen(view)).toBe(true);
  });

  describe('{ fallback } — a per-call default in place of the built-in one (Q11)', () => {
    it('used where the built-in default would be: after instance / page / callbacks; replaces a built-in; no default → the key', () => {
      const labels = createLabels(host, DEFAULTS as Record<string, string>, () => null);
      expect(labels.text('buttons.bold', undefined, { fallback: 'Bold' })).toBe('Bold'); // derived key, no built-in
      expect(labels.text('buttons.bold')).toBe('buttons.bold'); // no default, no fallback → the key
      expect(labels.text('messages.empty', undefined, { fallback: 'Empty here' })).toBe('Empty here'); // in place of the built-in
      expect(labels.text('messages.empty', undefined, { fallback: '' })).toBe(''); // '' is a deliberate empty default
      page().locale = { labels: { 'web-x.buttons.bold': 'Tučně' } };
      expect(labels.text('buttons.bold', undefined, { fallback: 'Bold' })).toBe('Tučně'); // page dictionary wins
      const own = { 'buttons.bold': 'Mine' };
      expect(createLabels(host, DEFAULTS as Record<string, string>, () => own).text('buttons.bold', undefined, { fallback: 'Bold' })).toBe('Mine');
      expect(labels.text('buttons.bold')).toBe('Tučně'); // per call: nothing is remembered
    });

    it('translateCallback gets the fallback as template; null → the fallback', () => {
      const seen: string[] = [];
      page().locale = { translateCallback: (ctx: { key: string; template: string }) => (seen.push(ctx.template), ctx.key === 'web-x.buttons.a' ? 'A!' : null) };
      const labels = createLabels(host, DEFAULTS as Record<string, string>, () => null);
      expect(labels.text('buttons.a', undefined, { fallback: 'A' })).toBe('A!');
      expect(labels.text('buttons.b', undefined, { fallback: 'B' })).toBe('B');
      expect(seen).toEqual(['A', 'B']);
    });

    it('placeholders + number formatting apply; html() treats it as a template (values escaped, or all with shouldEscapeLabels)', () => {
      const labels = createLabels(host, DEFAULTS as Record<string, string>, () => null, { getLocale: () => 'en-US' });
      expect(labels.text('labels.n', { ctx: { count: 12345 } }, { fallback: '{ctx.count} words' })).toBe('12,345 words');
      expect(labels.html('labels.v', { value: '<i>' }, { fallback: '<b>Add</b> {value}' })).toBe('<b>Add</b> &lt;i&gt;');
      page().security = { shouldEscapeLabels: true };
      expect(labels.html('labels.v', { value: '<i>' }, { fallback: '<b>Add</b> {value}' })).toBe('&lt;b&gt;Add&lt;/b&gt; &lt;i&gt;');
    });

    it('an ariaLabels key on its fallback still takes a customized sibling; createLabelsView passes the option', () => {
      const labels = createLabels(host, { 'buttons.bold': 'Bold' } as Record<string, string>, () => ({ 'buttons.bold': 'Tučně' }));
      expect(labels.text('ariaLabels.bold', undefined, { fallback: 'Bold' })).toBe('Tučně');
      const view = createLabelsView(createLabels(host, DEFAULTS as Record<string, string>, () => null));
      expect(view.text('buttons.x', undefined, { fallback: 'X' })).toBe('X');
      expect(view.html('buttons.x', { v: '<' }, { fallback: '{v}' })).toBe('&lt;');
    });
  });

  it('a number param is shown locale-formatted; translateCallback gets the raw number; a string stays as is', () => {
    const labels = createLabels(host, DEFAULTS, () => null, { getLocale: () => 'en-US' });
    expect(labels.text('labels.count', { count: 12345 })).toBe('12,345 files');
    expect(labels.text('labels.count', { count: '2026' })).toBe('2026 files'); // a string: not grouped
    page().locale = { thousandsSeparator: ' ' };
    expect(labels.text('labels.count', { count: 12345 })).toBe('12 345 files');
    let seen: unknown;
    page().locale = { translateCallback: (ctx: { params: Record<string, unknown> }) => ((seen = ctx.params.count), 'x') };
    labels.text('labels.count', { count: 12345 });
    expect(seen).toBe(12345);
  });

  describe('sibling fallback (ariaLabels / tooltips nobody set → a customized twin with the same name)', () => {
    const TWINS = {
      'labels.prompt': 'Drop files here',
      'ariaLabels.prompt': 'Drop files here',
      'buttons.clear': 'Clear',
      'ariaLabels.clear': 'Clear',
      'tooltips.clear': 'Clear the value',
      'ariaLabels.close': 'Close',
      'tooltips.close': 'Close',
      'messages.noData': 'No data',
      'labels.noData': 'unused',
    };
    const el = document.createElement('web-dz');

    it('getLabelFallbackKeys: visible texts first; visible types have none', () => {
      expect(getLabelFallbackKeys('ariaLabels.x')).toEqual(['buttons.x', 'labels.x', 'headers.x', 'messages.x', 'menuItems.x', 'tooltips.x']);
      expect(getLabelFallbackKeys('tooltips.x')).toEqual(['buttons.x', 'labels.x', 'menuItems.x', 'ariaLabels.x']);
      expect(getLabelFallbackKeys('buttons.x')).toEqual([]);
      expect(getLabelFallbackKeys('nodot')).toEqual([]);
    });

    it('a twin with markup gives a text use its TEXT (no tags); an html use keeps the markup', () => {
      const labels = createLabels(el, TWINS, () => ({ 'buttons.clear': '<b>Vymazat</b> &amp; zavřít' }));
      expect(labels.text('ariaLabels.clear')).toBe('Vymazat & zavřít');
      expect(labels.text('tooltips.clear')).toBe('Vymazat & zavřít');
      expect(labels.html('ariaLabels.clear')).toBe('<b>Vymazat</b> &amp; zavřít');
      expect(labels.text('buttons.clear')).toBe('<b>Vymazat</b> &amp; zavřít'); // its own key: as written
    });

    it('only the visible text translated → the aria name follows it (instance or page); nothing set → English', () => {
      let own: Record<string, unknown> | null = { 'labels.prompt': 'Přetáhněte soubory sem' };
      const labels = createLabels(el, TWINS, () => own);
      expect(labels.text('ariaLabels.prompt')).toBe('Přetáhněte soubory sem');
      expect(labels.template('ariaLabels.prompt')).toBe('Přetáhněte soubory sem');
      own = null;
      expect(labels.text('ariaLabels.prompt')).toBe('Drop files here');
      page().locale = { labels: { 'web-dz.buttons.clear': 'Vymazat' } };
      expect(labels.text('ariaLabels.clear')).toBe('Vymazat');
      expect(labels.text('tooltips.clear')).toBe('Vymazat'); // buttons.x comes before its own English
      expect(labels.all()['ariaLabels.clear']).toBe('Vymazat');
    });

    it('a key that is set is respected, even in English; visible types never fall back', () => {
      const own = { 'labels.prompt': 'Přetáhněte', 'ariaLabels.prompt': 'Drop files here', 'labels.noData': 'Nic' };
      const labels = createLabels(el, TWINS, () => own);
      expect(labels.text('ariaLabels.prompt')).toBe('Drop files here');
      expect(labels.text('messages.noData')).toBe('No data');
    });

    it('order: a visible twin beats the tooltip; a sibling the component lacks is skipped', () => {
      page().locale = { labels: { 'web-dz.tooltips.close': 'Zavřít panel', 'web-dz.buttons.close': 'not a key of this component' } };
      const labels = createLabels(el, TWINS, () => null);
      expect(labels.text('ariaLabels.close')).toBe('Zavřít panel');
      page().locale = { labels: { 'web-dz.tooltips.clear': 'Vymaže hodnotu', 'web-dz.buttons.clear': 'Vymazat' } };
      expect(labels.text('ariaLabels.clear')).toBe('Vymazat');
    });

    it('translateCallback: own key first, then the twin; null for both → English', () => {
      const asked: string[] = [];
      page().locale = {
        translateCallback: ({ key }: { key: string }) => (asked.push(key), key === 'web-dz.labels.prompt' ? 'Přetáhněte' : null),
      };
      const labels = createLabels(el, TWINS, () => null);
      expect(labels.text('ariaLabels.prompt')).toBe('Přetáhněte');
      expect(asked).toEqual(['web-dz.ariaLabels.prompt', 'web-dz.labels.prompt']);
      expect(labels.text('ariaLabels.close')).toBe('Close');
    });
  });

  it('formatLabel leaves unknown placeholders', () => {
    expect(formatLabel('{a} {b}', { a: 1 })).toBe('1 {b}');
  });

  it('formatLabel reads dotted paths (own properties only); a missing step stays as written', () => {
    const ctx = { remaining: 2, item: { text: 'Apple', tags: ['a'] }, none: null };
    expect(formatLabel('Up to {ctx.remaining} more: {ctx.item.text}', { ctx })).toBe('Up to 2 more: Apple');
    expect(formatLabel('{ctx.item.tags.0}|{ctx.none}|{ctx.nope}|{ctx.item.text.length}', { ctx })).toBe('a||{ctx.nope}|{ctx.item.text.length}');
    expect(formatLabel('{ctx.toString}', { ctx })).toBe('{ctx.toString}'); // inherited → not a param
  });

  it('{ctx.*}: numbers locale-formatted at any depth, strings escaped at any depth in html(), the callback gets the ctx', () => {
    const DEFS = { 'placeholders.search': 'Up to {ctx.remaining} more of {ctx.total} ({ctx.item.text})' };
    const labels = createLabels(host, DEFS, () => null, { getLocale: () => 'cs' });
    const ctx = { remaining: 2, total: 12345, count: 2, item: { text: '<i>' } };
    expect(labels.text('placeholders.search', { ctx })).toBe('Up to 2 more of 12 345 (<i>)');
    expect(labels.html('placeholders.search', { ctx })).toBe('Up to 2 more of 12 345 (&lt;i&gt;)');
    expect(ctx.item.text).toBe('<i>'); // the caller's object is never touched
    const seen: Array<Record<string, unknown>> = [];
    page().locale = {
      translateCallback: ({ params }: { params: Record<string, unknown> }) => (seen.push(params), `n=${(params.ctx as { count: number }).count}`),
    };
    expect(labels.html('placeholders.search', { ctx })).toBe('n=2');
    expect((seen[0]!.ctx as { item: { text: string }; total: number }).item.text).toBe('&lt;i&gt;'); // HTML: escaped data
    expect((seen[0]!.ctx as { total: number }).total).toBe(12345); // raw number for plural rules
  });
});

describe('BlissElement.localeChanged()', () => {
  class LocaleEl extends BlissElement {
    static inputs = [];
    calls = 0;
    protected override localeChanged(): void {
      this.calls++;
    }
  }
  define('locale-hook-el', LocaleEl);

  it('fires on a change while connected (not on the first connect); replays a change missed while detached', async () => {
    const el = document.createElement('locale-hook-el') as LocaleEl;
    document.body.append(el);
    await el.whenSettled();
    expect(el.calls).toBe(0);
    page().locale = { locale: 'cs' };
    expect(el.calls).toBe(1);
    el.remove();
    page().locale = { locale: 'de' };
    expect(el.calls).toBe(1);
    document.body.append(el);
    expect(el.calls).toBe(2);
    el.remove();
    document.body.append(el); // nothing changed meanwhile
    expect(el.calls).toBe(2);
    el.destroy();
    el.remove();
  });
});
