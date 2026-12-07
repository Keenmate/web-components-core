/**
 * Core's input-row factories a component spreads into its `static inputs`
 * (`...createMenuPresentationInputs()`): the extractor can't read a call from a package import, so it
 * reads these instead — source text generated from the RUNTIME rows, so the manifest can't drift
 * from what the element actually takes.
 */
import type { InputDef } from '../inputs/types.js';
import { createMenuPresentationInputs } from '../menu/inputs.js';
import { PLACEMENTS } from '../positioning/types.js';
import { SEARCH_BEHAVIORS, SEARCH_MATCHES } from '../search/types.js';
import { VALUE_FORMATS } from '../dom/form-inputs.js';
import { PRESENTATIONS } from '../overlay/presentation.js';
import { OPEN_TRIGGERS } from '../overlay/open-trigger.js';

/** A literal in the manifest's usual spelling (single-quoted strings, like hand-written tables). */
function lit(value: unknown): string {
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (Array.isArray(value)) return `[${value.map(lit).join(', ')}]`;
  return JSON.stringify(value);
}

/** One runtime row as a table-row literal the extractor parses (enum converters only, for now). */
function rowSource(row: InputDef): string {
  const values = (row.converter as { values?: readonly string[] } | undefined)?.values;
  const fields = [
    `configKey: ${lit(row.configKey)}`,
    row.attribute ? `attribute: ${lit(row.attribute)}` : '',
    values ? `converter: toEnum(${lit(values)}, { default: ${lit(row.default)} })` : '',
    row.default !== undefined ? `default: ${lit(row.default)}` : '',
    row.on ? `on: ${lit(row.on)}` : '',
    row.shouldReflect ? 'shouldReflect: true' : '',
    row.description ? `description: ${lit(row.description)}` : '',
  ].filter(Boolean);
  return `{ ${fields.join(', ')} }`;
}

/** Factory name → `const ROWS = [ … ];` source (the array is the statement's initializer). */
export const CORE_ROW_FACTORY_SOURCES: Readonly<Record<string, string>> = {
  createMenuPresentationInputs: `const ROWS = [${createMenuPresentationInputs().map(rowSource).join(', ')}];`,
};

/**
 * Core's value lists a component passes to `toEnum(LIST, …)` (SPEC §12.2), imported from the package: the
 * extractor can't read a package import, so it reads these — the RUNTIME values, so the manifest can't drift.
 */
export const CORE_VALUE_LISTS: Readonly<Record<string, readonly string[]>> = {
  PLACEMENTS, SEARCH_BEHAVIORS, SEARCH_MATCHES, VALUE_FORMATS, PRESENTATIONS, OPEN_TRIGGERS,
};
