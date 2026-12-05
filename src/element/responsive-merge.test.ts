import { describe, expect, it } from 'vitest';
import { toBool, toEnum, toInt, toText } from '../inputs/converters.js';
import type { InputDef } from '../inputs/types.js';
import {
  isResponsiveCallbackSetting,
  isResponsiveMapSetting,
  collectContainerLines,
  containerBand,
  mergeResponsiveMap,
  mergeResponsiveRule,
  parseContainerWidthKey,
  type ResponsiveMergeContext,
} from './responsive.js';

// The layer merge as pure functions (review I-16): no element, no DOM — an input table and a
// warning collector stand in for BlissElement.

const INPUTS: InputDef[] = [
  { configKey: 'layout', attribute: 'layout', converter: toEnum(['grid', 'list'] as const, { default: 'grid' }) },
  { configKey: 'columns', attribute: 'columns', converter: toInt({ min: 1, default: 3 }) },
  { configKey: 'label', attribute: 'label', converter: toText({ shouldTrim: true, default: 'Hi' }) },
  { configKey: 'isDisabled', attribute: 'disabled', converter: toBool('presence') },
  {
    configKey: 'preset',
    converter: toText(),
    getBatchValuesCallback: (value) => (value === 'compact' ? { columns: 1, layout: 'list' } : null),
  },
];

function context(over: Partial<ResponsiveMergeContext> = {}) {
  const warnings: string[] = [];
  const ctx: ResponsiveMergeContext = {
    getInput: (key) => INPUTS.find((d) => d.configKey === key),
    base: {},
    isFormAssociated: false,
    warn: (message) => warnings.push(message),
    ...over,
  };
  return { ctx, warnings };
}

describe('mergeResponsiveRule', () => {
  it('keeps valid keys (normalized), skips unknown / reserved / invalid ones with a warning', () => {
    const { ctx, warnings } = context();
    const out: Record<string, unknown> = {};
    const isOptOut = mergeResponsiveRule(ctx, { layout: 'list', label: '  Yo ', nope: 1, responsive: {}, columns: 0 }, 'rule', out);
    expect(isOptOut).toBe(false);
    expect(out).toEqual({ layout: 'list', label: 'Yo' });
    expect(warnings).toEqual([
      'rule: unknown key "nope" skipped',
      'rule: reserved key "responsive" skipped',
      'rule: invalid value for "columns" skipped',
    ]);
  });

  it('a page-wide (global) rule skips unknown keys silently', () => {
    const { ctx, warnings } = context();
    mergeResponsiveRule(ctx, { nope: 1 }, 'window.components.responsive', {}, true);
    expect(warnings).toEqual([]);
  });

  it('null is the opt-out signal, undefined is nothing, a non-object warns', () => {
    const { ctx, warnings } = context();
    expect(mergeResponsiveRule(ctx, null, 'r', {})).toBe(true);
    expect(mergeResponsiveRule(ctx, undefined, 'r', {})).toBe(false);
    expect(mergeResponsiveRule(ctx, 42, 'r', {})).toBe(false);
    expect(warnings).toEqual(['r returned a non-object; ignored']);
  });

  it('batch values come along unless the rule names them itself', () => {
    const { ctx } = context();
    const out: Record<string, unknown> = {};
    mergeResponsiveRule(ctx, { preset: 'compact', layout: 'grid' }, 'r', out);
    expect(out).toEqual({ preset: 'compact', layout: 'grid', columns: 1 });
  });

  it('a form-associated host refuses a disabled override', () => {
    const { ctx, warnings } = context({ isFormAssociated: true });
    const out: Record<string, unknown> = {};
    mergeResponsiveRule(ctx, { isDisabled: true }, 'r', out);
    expect(out).toEqual({});
    expect(warnings[0]).toContain('"isDisabled" can\'t be set by a responsive rule');
  });
});

describe('mergeResponsiveMap', () => {
  it('breakpoint entry first, device entry over it (device wins)', () => {
    const { ctx } = context();
    const out: Record<string, unknown> = {};
    mergeResponsiveMap(
      ctx,
      { breakpoint: { mobile: { layout: 'list', columns: 2 } }, device: { tablet: { columns: 4 } } },
      { device: 'tablet', breakpoint: 'mobile', container: 'wide' },
      'map',
      out,
    );
    expect(out).toEqual({ layout: 'list', columns: 4 });
  });

  it('container entry between breakpoint and device', () => {
    const { ctx } = context();
    const out: Record<string, unknown> = {};
    mergeResponsiveMap(
      ctx,
      {
        breakpoint: { mobile: { layout: 'list', columns: 2 } },
        container: { narrow: { layout: 'grid', columns: 1 } },
        device: { tablet: { columns: 4 } },
      },
      { device: 'tablet', breakpoint: 'mobile', container: 'narrow' },
      'map',
      out,
    );
    expect(out).toEqual({ layout: 'grid', columns: 4 });
  });

  it("container px keys: '<N' / '>=N' against the own width; named first, then < largest→smallest, then >= smallest→largest", () => {
    const { ctx, warnings } = context();
    const map = {
      container: {
        '>=200': { label: 'ge200' },
        '<600': { layout: 'list', columns: 6, label: 'lt600' },
        '<360': { columns: 1 },
        narrow: { layout: 'grid', columns: 9, label: 'narrow' },
        '>=100px': { label: 'ge100' },
        '<0': { columns: 2 },
        wider: { columns: 3 },
      },
    } as never;
    const at = (width: number, container: string) => {
      const out: Record<string, unknown> = {};
      mergeResponsiveMap(ctx, map, { device: 'desktop', breakpoint: 'desktop', container, width }, 'map', out);
      return out;
    };
    // 300: narrow, then <600, then <360 (tightest), then >=100, then >=200 (tightest).
    expect(at(300, 'narrow')).toEqual({ layout: 'list', columns: 1, label: 'ge200' });
    // 400: narrow, <600 only, >=100, >=200.
    expect(at(400, 'narrow')).toEqual({ layout: 'list', columns: 6, label: 'ge200' });
    // 700: medium (no entry), no < key matches.
    expect(at(700, 'medium')).toEqual({ label: 'ge200' });
    expect(warnings.filter((w) => w.includes('unknown key'))).toEqual(
      expect.arrayContaining([expect.stringContaining('"<0"'), expect.stringContaining('"wider"')]),
    );
  });

  it('container px key helpers: parse, the lines a map uses, the band a width reached', () => {
    expect(parseContainerWidthKey('<360')).toEqual({ op: '<', px: 360 });
    expect(parseContainerWidthKey('>= 900px')).toEqual({ op: '>=', px: 900 });
    expect(parseContainerWidthKey('narrow')).toBeNull();
    expect(parseContainerWidthKey('<=360')).toBeNull();
    expect(parseContainerWidthKey('<0')).toBeNull();
    const lines = collectContainerLines({ container: { '<360': {}, '>=900': {}, narrow: {} } }, null, { container: { '>=360': {} } });
    expect(lines).toEqual([360, 900]);
    expect([containerBand(359, lines), containerBand(360, lines), containerBand(899, lines), containerBand(900, lines)]).toEqual([0, 1, 1, 2]);
  });

  it('warns about unknown top-level keys and a non-object axis; a null entry opts out', () => {
    const { ctx, warnings } = context();
    expect(mergeResponsiveMap(ctx, { mobile: {}, device: 'x', breakpoint: { mobile: null } } as never, { device: 'mobile', breakpoint: 'mobile', container: 'wide' }, 'map', {})).toBe(true);
    expect(warnings).toEqual([
      expect.stringContaining('map: unknown top-level key(s) "mobile" ignored'),
      'map.device must be an object; ignored',
    ]);
  });
});

describe('setting validation (shared by page, tag and element setters)', () => {
  it('maps and callbacks, or null / undefined to clear', () => {
    expect([{}, { device: {} }, null, undefined].every(isResponsiveMapSetting)).toBe(true);
    expect([[], 'x', 5].some(isResponsiveMapSetting)).toBe(false);
    expect([() => ({}), null, undefined].every(isResponsiveCallbackSetting)).toBe(true);
    expect(isResponsiveCallbackSetting({})).toBe(false);
  });
});
