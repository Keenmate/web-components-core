import { describe, expect, it } from 'vitest';
import { PLACEMENTS } from './index.js';
import { toEnum } from '../index.js';

describe('PLACEMENTS', () => {
  it('lists the 12 floating-ui placements: four sides, each centred or -start / -end', () => {
    expect(PLACEMENTS).toHaveLength(12);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(PLACEMENTS).toEqual(expect.arrayContaining([side, `${side}-start`, `${side}-end`]));
    }
  });

  it('feeds a *-placement input: toEnum accepts every value and refuses anything else', () => {
    const converter = toEnum(PLACEMENTS, { default: 'top-start' });
    const parse = (raw: string, report: () => void) => converter.fromAttribute!(raw, { getAttribute: () => raw } as never, 'placement', report);
    for (const placement of PLACEMENTS) expect(parse(placement, () => { throw new Error(placement); })).toBe(placement);
    let isReported = false;
    parse('top-center', () => { isReported = true; });
    expect(isReported).toBe(true);
    expect(converter.validate?.('left-end')).toBeTruthy();
    expect(converter.validate?.('center')).toBeFalsy();
  });
});
