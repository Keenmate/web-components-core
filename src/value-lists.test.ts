import { describe, expect, it } from 'vitest';
import { PLACEMENTS } from './positioning/index.js';
import { SEARCH_BEHAVIORS, SEARCH_MATCHES } from './search/index.js';
import { isLabels } from './locale/index.js';
import { OPEN_TRIGGERS, PRESENTATIONS, VALUE_FORMATS, toEnum, toObject } from './index.js';

/** The value lists core exports for components' enum inputs (`toEnum(LIST, …)`), one per shared attribute. */
const parse = (list: readonly string[], raw: string, report: () => void) =>
  toEnum(list as readonly [string, ...string[]], { default: list[0] }).fromAttribute!(raw, { getAttribute: () => raw } as never, 'attr', report);

describe('PLACEMENTS', () => {
  it('lists the 12 floating-ui placements: four sides, each centred or -start / -end', () => {
    expect(PLACEMENTS).toHaveLength(12);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(PLACEMENTS).toEqual(expect.arrayContaining([side, `${side}-start`, `${side}-end`]));
    }
  });
});

describe('shared value lists', () => {
  it('match the values core itself handles', () => {
    expect([...SEARCH_BEHAVIORS]).toEqual(['normalized', 'case-insensitive', 'exact']);
    expect([...SEARCH_MATCHES]).toEqual(['contains', 'equals', 'starts-with', 'word-starts-with', 'ends-with', 'word-ends-with', 'regex']);
    expect([...VALUE_FORMATS]).toEqual(['json', 'text', 'array']);
    expect([...PRESENTATIONS]).toEqual(['auto', 'floating', 'modal', 'fullscreen']);
    expect([...OPEN_TRIGGERS]).toEqual(['focus', 'typing', 'manual']);
  });

  it.each([
    ['PLACEMENTS', PLACEMENTS, 'top-center'],
    ['SEARCH_BEHAVIORS', SEARCH_BEHAVIORS, 'fuzzy'],
    ['SEARCH_MATCHES', SEARCH_MATCHES, 'like'],
    ['VALUE_FORMATS', VALUE_FORMATS, 'csv'],
    ['PRESENTATIONS', PRESENTATIONS, 'drawer'],
    ['OPEN_TRIGGERS', OPEN_TRIGGERS, 'hover'],
  ] as const)('%s feeds toEnum: every value accepted, anything else reported', (_name, list, bad) => {
    for (const value of list) expect(parse(list, value, () => { throw new Error(value); })).toBe(value);
    let isReported = false;
    parse(list, bad, () => { isReported = true; });
    expect(isReported).toBe(true);
  });
});

describe('isLabels', () => {
  it('accepts a plain object of strings, refuses anything else', () => {
    expect(isLabels({})).toBe(true);
    expect(isLabels({ 'messages.noResults': 'Nic', 'buttons.ok': '' })).toBe(true);
    expect(isLabels(Object.assign(Object.create(null), { a: 'b' }))).toBe(true);
    expect(isLabels({ 'messages.noResults': undefined, 'buttons.ok': 'OK' })).toBe(true); // Partial<L>: a key not set
    for (const bad of [null, undefined, 'x', 5, [], ['a'], { a: 5 }, { a: null }, { a: () => 'x' }, new Map(), new Date()]) {
      expect(isLabels(bad)).toBe(false);
    }
  });

  it('as a labels row validator: the JSON attribute with a non-string value is refused', () => {
    const converter = toObject({ validate: isLabels });
    let isReported = false;
    converter.fromAttribute!('{"x":5}', { getAttribute: () => '{"x":5}' } as never, 'labels', () => { isReported = true; });
    expect(isReported).toBe(true);
    expect(converter.validate?.({ x: 'y' })).toBeTruthy();
  });
});
