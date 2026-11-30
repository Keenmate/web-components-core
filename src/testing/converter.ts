/**
 * `runConverter()` — run a converter's attribute path the way core does, and report whether it
 * flagged the string as invalid (SPEC §6: an invalid attribute warns and keeps the previous value,
 * so the returned fallback alone can't tell "invalid" from "parsed to the default"). Pure — no DOM.
 */

import type { AttrReader, Converter } from '../inputs/types.js';

/** What {@link runConverter} returns. */
export interface ConverterRun<V> {
  /** What `fromAttribute` returned (core ignores it when `isInvalid`). */
  value: V;
  /** The converter called `reportInvalid` — core would warn and keep the previous value. */
  isInvalid: boolean;
  /** The reason it passed to `reportInvalid`, if any. */
  reason: string | undefined;
}

/** A reader for "no other attributes present". */
const ABSENT_READER: AttrReader = { getAttribute: () => null, hasAttribute: () => false };

/**
 * Parse `raw` (`null` = the attribute is absent) through `converter.fromAttribute`, as core
 * does for attribute `attribute` (default `'x'`); `reader` answers the converter's reads of other
 * attributes (default: none present). A converter without `fromAttribute` passes `raw` through.
 *
 * ```ts
 * expect(runConverter(toInt({ min: 0 }), '-3')).toEqual({ value: 0, isInvalid: true, reason: expect.any(String) });
 * ```
 */
export function runConverter<V>(
  converter: Converter<V>,
  raw: string | null,
  opts: { attribute?: string; reader?: AttrReader } = {},
): ConverterRun<V> {
  let isInvalid = false;
  let reason: string | undefined;
  if (!converter.fromAttribute) return { value: raw as unknown as V, isInvalid, reason };
  const value = converter.fromAttribute(raw, opts.reader ?? ABSENT_READER, opts.attribute ?? 'x', (why?: string) => {
    isInvalid = true;
    reason ??= why;
  });
  return { value, isInvalid, reason };
}
