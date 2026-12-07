/**
 * Read a BlissElement's `static inputs` / `static events` tables from the
 * TypeScript AST and turn them into Custom Elements Manifest data (SPEC §12.4).
 * This is the source-of-truth split in action: the tables give the STRUCTURE
 * (attribute↔property mapping, type, default, shouldReflect), while `description` /
 * `deprecated` on each row give the PROSE. Pure — it takes the `ts` API and a
 * `SourceFile`, so it is unit-testable with the `typescript` package alone; the
 * analyzer plugin ({@link ./plugin}) is a thin wrapper that feeds these results
 * into the manifest.
 */
import type * as TsNamespace from 'typescript';
import { CORE_ROW_FACTORY_SOURCES, CORE_VALUE_LISTS } from './core-row-factories.js';

type TS = typeof import('typescript');
type Node = TsNamespace.Node;
type Expression = TsNamespace.Expression;
type SourceFile = TsNamespace.SourceFile;
type ObjectLiteralExpression = TsNamespace.ObjectLiteralExpression;

/** A type annotation as text (the CEM schema's `Type` object). */
export interface ExtractedTypeAnnotation {
  text: string;
}

export interface ExtractedAttribute {
  name: string;
  fieldName?: string;
  type?: ExtractedTypeAnnotation;
  default?: string;
  description?: string;
  deprecated?: string | boolean;
}

export interface ExtractedMember {
  kind: 'field' | 'method';
  name: string;
  privacy: 'public';
  /** A read-only field (a getter without a setter). */
  readonly?: boolean;
  /** Methods: the parameters and return type. */
  parameters?: { name: string; type?: ExtractedTypeAnnotation; optional?: boolean }[];
  return?: { type: ExtractedTypeAnnotation };
  type?: ExtractedTypeAnnotation;
  default?: string;
  attribute?: string;
  reflects?: boolean;
  description?: string;
  deprecated?: string | boolean;
}

export interface ExtractedEvent {
  name: string;
  description?: string;
  deprecated?: string | boolean;
}

/**
 * Reads a sibling module for a table spread imported from it (`import { SHARED } from './shared.js'`):
 * given the importing file and the specifier, the parsed source file, or `undefined` when it can't
 * be read. The CEM plugin passes a file-system reader; without one, imported spreads stay unread.
 */
export type ModuleReader = (fromFile: string, specifier: string) => SourceFile | undefined;

/** Options for {@link extractBlissClass} / {@link extractBlissClasses}. */
export interface ExtractOptions {
  /** Resolve `...SHARED` spreads imported from a relative module. */
  readModule?: ModuleReader;
}

export interface ExtractedClass {
  name: string;
  /** The class declares a `static inputs` table (not just `static events`). */
  hasInputTable: boolean;
  attributes: ExtractedAttribute[];
  members: ExtractedMember[];
  events: ExtractedEvent[];
  /** Table parts the extractor couldn't read statically (left out of the manifest). */
  warnings?: string[];
}

/** A `registerComponent('tag', Class, …)` call linking a tag name to a class. */
export interface ExtractedRegistration {
  tagName: string;
  /**
   * The class's DECLARED name: an import alias (`import { GridElement as _G }`) is followed to
   * the exported declaration (re-exports too, when a module reader is given).
   */
  className: string;
  /** The identifier written in the call, when it differs from {@link className} (an alias). */
  localName?: string;
  /** The file the class is declared in, when it was resolved to one. */
  fileName?: string;
  /** Why the class argument couldn't be resolved to a declaration (a package import, an unreadable module, …). */
  unresolved?: string;
}

/** Peel `(expr)`, `expr as T`, `expr satisfies T` down to the underlying expression. */
function unwrap(ts: TS, expr: Expression): Expression {
  let e = expr;
  while (
    ts.isParenthesizedExpression(e) ||
    ts.isAsExpression(e) ||
    (ts.isSatisfiesExpression && ts.isSatisfiesExpression(e))
  ) {
    e = e.expression;
  }
  return e;
}

/** The static text name of a property/identifier name node, if it is a plain name. */
function nameOf(ts: TS, name: TsNamespace.PropertyName | TsNamespace.BindingName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  return undefined;
}

/** The initializer of property `key` on an object literal, if present. */
function propOf(ts: TS, obj: ObjectLiteralExpression, key: string): Expression | undefined {
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p) && nameOf(ts, p.name) === key) return p.initializer;
  }
  return undefined;
}

function stringOf(ts: TS, expr: Expression | undefined): string | undefined {
  return expr && ts.isStringLiteralLike(expr) ? expr.text : undefined;
}

function boolOf(ts: TS, expr: Expression | undefined): boolean | undefined {
  if (!expr) return undefined;
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return false;
  return undefined;
}

/** `deprecated` may be `true`/`false` or a reason string. */
function deprecatedOf(ts: TS, obj: ObjectLiteralExpression): string | boolean | undefined {
  const e = propOf(ts, obj, 'deprecated');
  if (!e) return undefined;
  const b = boolOf(ts, e);
  if (b !== undefined) return b;
  return stringOf(ts, e);
}

/** A leading `/** … *\/` or `//` comment on a node, flattened to one line. */
function leadingComment(ts: TS, node: Node, sf: SourceFile): string | undefined {
  const full = sf.getFullText();
  const ranges = ts.getLeadingCommentRanges(full, node.getFullStart());
  if (!ranges || ranges.length === 0) return undefined;
  // The closest comment; for `//` lines, the whole run of consecutive `//` lines above the row.
  let first = ranges.length - 1;
  if (ranges[first]!.kind === ts.SyntaxKind.SingleLineCommentTrivia) {
    while (first > 0 && ranges[first - 1]!.kind === ts.SyntaxKind.SingleLineCommentTrivia) first--;
  }
  const raw = ranges
    .slice(first)
    .map((r) => full.slice(r.pos, r.end))
    .join('\n');
  const cleaned = raw
    .replace(/^\/\*\*?/, '')
    .replace(/\*\/$/, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*? ?/, '').replace(/^\/\/ ?/, '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();
  return cleaned || undefined;
}

/** Description from the row's `description` property, else a leading comment. */
function descriptionOf(ts: TS, obj: ObjectLiteralExpression, node: Node, sf: SourceFile): string | undefined {
  return stringOf(ts, propOf(ts, obj, 'description')) ?? leadingComment(ts, node, sf);
}

/** Follow an identifier to its `const NAME = […]` initializer within the same file; unwrap `as const`. */
function resolveArrayLiteral(
  ts: TS,
  expr: Expression,
  sf: SourceFile,
): TsNamespace.ArrayLiteralExpression | undefined {
  const e = unwrap(ts, expr);
  if (ts.isArrayLiteralExpression(e)) return e;
  if (ts.isIdentifier(e)) {
    const target = e.text;
    for (const stmt of sf.statements) {
      if (!ts.isVariableStatement(stmt)) continue;
      for (const decl of stmt.declarationList.declarations) {
        if (nameOf(ts, decl.name) === target && decl.initializer) {
          const init = unwrap(ts, decl.initializer);
          if (ts.isArrayLiteralExpression(init)) return init;
        }
      }
    }
  }
  return undefined;
}

/**
 * `toEnum(PLACEMENTS, …)` with the list imported from `@keenmate/web-components-core` (any subpath, any alias):
 * core's runtime values (`CORE_VALUE_LISTS`) — a package import isn't part of the analysis.
 */
function coreValueList(ts: TS, expr: Expression, sf: SourceFile): readonly string[] | undefined {
  const e = unwrap(ts, expr);
  if (!ts.isIdentifier(e)) return undefined;
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const from = stmt.moduleSpecifier.text;
    if (from !== '@keenmate/web-components-core' && !from.startsWith('@keenmate/web-components-core/')) continue;
    const bindings = stmt.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const spec = bindings.elements.find((el) => el.name.text === e.text);
    if (spec) return CORE_VALUE_LISTS[(spec.propertyName ?? spec.name).text];
  }
  return undefined;
}

/** Derive a TS type string from a `to*` converter call expression. */
function typeFromConverter(ts: TS, expr: Expression | undefined, sf: SourceFile): ExtractedTypeAnnotation | undefined {
  if (!expr) return undefined;
  const call = unwrap(ts, expr);
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return undefined;
  const name = call.expression.text;
  const args = call.arguments;
  switch (name) {
    case 'toEnum': {
      // The members can be an inline array, an `as const` array, or an
      // identifier referencing a shared `const NAMES = [...] as const` — so
      // resolve through `resolveArrayLiteral` rather than only matching a bare
      // ArrayLiteralExpression (which misses both the `as const` and the shared
      // identifier forms components actually use).
      const arr = args[0] ? resolveArrayLiteral(ts, args[0], sf) : undefined;
      const coreList = !arr && args[0] ? coreValueList(ts, args[0], sf) : undefined;
      // `isNullable` (or no default: an absent attribute is null, "the engine decides") admits null.
      const opts = args[1] && ts.isObjectLiteralExpression(args[1]) ? args[1] : undefined;
      const isNullable = (opts && boolOf(ts, propOf(ts, opts, 'isNullable')) === true) || !(opts && propOf(ts, opts, 'default'));
      const orNull = isNullable ? ' | null' : '';
      if (arr) {
        const members = arr.elements
          .map((el) => stringOf(ts, el))
          .filter((v): v is string => v !== undefined)
          .map((v) => `'${v}'`);
        if (members.length) return { text: members.join(' | ') + orNull };
      }
      if (coreList?.length) return { text: coreList.map((v) => `'${v}'`).join(' | ') + orNull };
      return { text: 'string' + orNull };
    }
    case 'toCssLength':
      return { text: 'string' };
    case 'toInt':
    case 'toFloat':
    case 'toBytes':
      return { text: 'number' };
    case 'toText': {
      const opts = args[0];
      const nullable = opts && ts.isObjectLiteralExpression(opts) && boolOf(ts, propOf(ts, opts, 'isNullable')) === true;
      return { text: nullable ? 'string | null' : 'string' };
    }
    case 'toBool': {
      const mode = stringOf(ts, args[0]);
      return { text: mode === 'tristate' ? 'boolean | null' : 'boolean' };
    }
    case 'toList': {
      const opts = args[0] && ts.isObjectLiteralExpression(args[0]) ? args[0] : undefined;
      const itemType = opts ? stringOf(ts, propOf(ts, opts, 'itemType')) : undefined;
      return { text: itemType === 'int' ? 'number[]' : 'string[]' };
    }
    case 'toObjectArray':
      return { text: 'unknown[]' };
    case 'toObject':
      return { text: 'object' };
    case 'toValue':
      return { text: 'unknown' };
    case 'toFunction':
      return { text: 'Function | null' };
    case 'toCustom':
      return { text: 'unknown' };
    default:
      return undefined;
  }
}

/** What `toBool(mode)` resolves a missing attribute to — its default, implied by the mode. */
const BOOL_MODE_DEFAULTS: Record<string, string> = {
  presence: 'false',
  'default-false': 'false',
  'default-true': 'true',
  tristate: 'null',
};

/**
 * The default value's source text: the row's `default`, else the converter's `default` option,
 * else what the converter implies (`toBool` mode, `toText` → `''`).
 */
function defaultText(ts: TS, row: ObjectLiteralExpression, converter: Expression | undefined, sf: SourceFile): string | undefined {
  const rowDefault = propOf(ts, row, 'default');
  if (rowDefault) return rowDefault.getText(sf);
  if (converter) {
    const call = unwrap(ts, converter);
    if (ts.isCallExpression(call) && ts.isIdentifier(call.expression)) {
      const name = call.expression.text;
      if (name === 'toBool') {
        const mode = stringOf(ts, call.arguments[0]);
        if (mode && BOOL_MODE_DEFAULTS[mode]) return BOOL_MODE_DEFAULTS[mode];
      }
    }
    if (ts.isCallExpression(call)) {
      for (const arg of call.arguments) {
        if (ts.isObjectLiteralExpression(arg)) {
          const d = propOf(ts, arg, 'default');
          if (d) return d.getText(sf);
        }
      }
    }
  }
  return undefined;
}

/** Turn one `InputDef` row object literal into an attribute (if any) + a member. */
function extractInput(
  ts: TS,
  row: ObjectLiteralExpression,
  sf: SourceFile,
): { attribute?: ExtractedAttribute; member?: ExtractedMember } {
  const configKey = stringOf(ts, propOf(ts, row, 'configKey'));
  if (!configKey) return {};
  const attribute = stringOf(ts, propOf(ts, row, 'attribute'));
  const converter = propOf(ts, row, 'converter');
  // A doc-only `type: '…'` field overrides the converter-derived type — the only
  // way to publish a precise callback signature / generic the converter can't
  // express (`toFunction()` is otherwise always `Function`).
  const typeOverride = stringOf(ts, propOf(ts, row, 'type'));
  const type = typeOverride ? { text: typeOverride } : typeFromConverter(ts, converter, sf);
  const def = defaultText(ts, row, converter, sf);
  const reflects = boolOf(ts, propOf(ts, row, 'shouldReflect')) === true;
  const description = descriptionOf(ts, row, row, sf);
  const deprecated = deprecatedOf(ts, row);

  const member: ExtractedMember = {
    kind: 'field',
    name: configKey,
    privacy: 'public',
    ...(type ? { type } : {}),
    ...(def !== undefined ? { default: def } : {}),
    ...(attribute ? { attribute } : {}),
    ...(reflects ? { reflects: true } : {}),
    ...(description ? { description } : {}),
    ...(deprecated !== undefined ? { deprecated } : {}),
  };

  if (!attribute) return { member };

  const attr: ExtractedAttribute = {
    name: attribute,
    fieldName: configKey,
    ...(type ? { type } : {}),
    ...(def !== undefined ? { default: def } : {}),
    ...(description ? { description } : {}),
    ...(deprecated !== undefined ? { deprecated } : {}),
  };
  return { attribute: attr, member };
}

/** Turn one `static events` entry (bare string or `EventDef`) into an event. */
function extractEvent(ts: TS, entry: Expression, sf: SourceFile): ExtractedEvent | undefined {
  const bare = stringOf(ts, entry);
  if (bare) return { name: bare };
  if (ts.isObjectLiteralExpression(entry)) {
    const name = stringOf(ts, propOf(ts, entry, 'name'));
    if (!name) return undefined;
    const description = descriptionOf(ts, entry, entry, sf);
    const deprecated = deprecatedOf(ts, entry);
    return { name, ...(description ? { description } : {}), ...(deprecated !== undefined ? { deprecated } : {}) };
  }
  return undefined;
}

/** A class the extractor reads: `class X …` or `const X = class …`. */
type ClassLike = TsNamespace.ClassDeclaration | TsNamespace.ClassExpression;

/** The class's name: its own, else the `const` it is assigned to. */
function classNameOf(ts: TS, cls: ClassLike): string | undefined {
  if (cls.name) return cls.name.text;
  const parent = cls.parent;
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  return undefined;
}

/**
 * The value of a `static <name>`: a property initializer, or what a `static get <name>()`
 * returns (its first top-level `return`).
 */
function staticMember(ts: TS, cls: ClassLike, name: string): Expression | undefined {
  for (const member of cls.members) {
    const isStatic = ts.canHaveModifiers(member) && ts.getModifiers(member)?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword);
    if (!isStatic || !member.name || nameOf(ts, member.name) !== name) continue;
    if (ts.isPropertyDeclaration(member) && member.initializer) return member.initializer;
    if (ts.isGetAccessorDeclaration(member) && member.body) {
      for (const stmt of member.body.statements) {
        if (ts.isReturnStatement(stmt) && stmt.expression) return stmt.expression;
      }
    }
  }
  return undefined;
}

/** Follow an identifier to its `const NAME = { … }` initializer within the same file. */
function resolveObjectLiteral(ts: TS, expr: Expression, sf: SourceFile): ObjectLiteralExpression | undefined {
  const e = unwrap(ts, expr);
  if (ts.isObjectLiteralExpression(e)) return e;
  if (!ts.isIdentifier(e)) return undefined;
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (nameOf(ts, decl.name) === e.text && decl.initializer) {
        const init = unwrap(ts, decl.initializer);
        if (ts.isObjectLiteralExpression(init)) return init;
      }
    }
  }
  return undefined;
}

/** A table entry and the file it is written in (a spread imported from a sibling module lives there). */
interface TableEntry {
  el: Expression;
  sf: SourceFile;
}

/**
 * A table array: an array literal, a same-file `const` array, or a `const` array a relative
 * module exports and this file imports by name (`import { SHARED as S } from './shared.js'`).
 */
function resolveTableArray(
  ts: TS,
  expr: Expression,
  sf: SourceFile,
  opts: ExtractOptions,
): { arr: TsNamespace.ArrayLiteralExpression; sf: SourceFile } | undefined {
  const local = resolveArrayLiteral(ts, expr, sf);
  if (local) return { arr: local, sf };
  const e = unwrap(ts, expr);
  if (!ts.isIdentifier(e) || !opts.readModule) return undefined;
  const { found } = resolveBinding(ts, e.text, sf, opts);
  if (!found || found.sf === sf) return undefined;
  const arr = resolveArrayLiteral(ts, ts.factory.createIdentifier(found.name), found.sf);
  return arr ? { arr, sf: found.sf } : undefined;
}

/** A top-level binding resolved to the file that declares it, under its declared name. */
interface ResolvedBinding {
  found?: { name: string; sf: SourceFile };
  /** Why it couldn't be followed (only when `found` is missing). */
  reason?: string;
}

/** Is `name` declared at the top level of `sf` (a class, a function, or a `const`/`let`/`var`)? */
function declaresLocally(ts: TS, name: string, sf: SourceFile): boolean {
  for (const stmt of sf.statements) {
    if ((ts.isClassDeclaration(stmt) || ts.isFunctionDeclaration(stmt)) && stmt.name?.text === name) return true;
    if (ts.isVariableStatement(stmt) && stmt.declarationList.declarations.some((d) => nameOf(ts, d.name) === name)) return true;
  }
  return false;
}

/**
 * Follow a top-level identifier of `sf` to its declaration: declared here, or imported (named,
 * aliased, or default) from a RELATIVE module the reader can read — re-exports followed there.
 */
function resolveBinding(ts: TS, local: string, sf: SourceFile, opts: ExtractOptions, depth = 0): ResolvedBinding {
  if (declaresLocally(ts, local, sf)) return { found: { name: local, sf } };
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier) || !stmt.importClause) continue;
    const clause = stmt.importClause;
    let exported: string | undefined;
    if (clause.name?.text === local) exported = 'default';
    const bindings = clause.namedBindings;
    if (!exported && bindings && ts.isNamedImports(bindings)) {
      const spec = bindings.elements.find((el) => el.name.text === local);
      if (spec) exported = (spec.propertyName ?? spec.name).text;
    }
    if (!exported) continue;
    const specifier = stmt.moduleSpecifier.text;
    if (!specifier.startsWith('.')) return { reason: `it is imported from the package '${specifier}', which isn't part of this analysis` };
    if (!opts.readModule) return { reason: `it is imported from '${specifier}' and no module reader was given` };
    const target = opts.readModule(sf.fileName, specifier);
    if (!target) return { reason: `its module '${specifier}' couldn't be read` };
    return resolveExport(ts, exported, target, opts, depth + 1);
  }
  return { reason: 'it is neither declared nor imported in this file' };
}

/**
 * Follow an export of `sf` to its declaration: `export class X`, `export { a as X }`,
 * `export { a as X } from './m'`, `export * from './m'`, `export default class X` / `export default X`.
 */
function resolveExport(ts: TS, exported: string, sf: SourceFile, opts: ExtractOptions, depth: number): ResolvedBinding {
  if (depth > 8) return { reason: 'the re-export chain is too deep' };
  const stars: string[] = [];
  for (const stmt of sf.statements) {
    if (exported === 'default') {
      const isDefault = ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
      if (ts.isClassDeclaration(stmt) && stmt.name && isDefault) return { found: { name: stmt.name.text, sf } };
      if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
        const e = unwrap(ts, stmt.expression);
        if (ts.isIdentifier(e)) return resolveBinding(ts, e.text, sf, opts, depth);
      }
    }
    if (!ts.isExportDeclaration(stmt) || stmt.isTypeOnly) continue;
    const from = stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier) ? stmt.moduleSpecifier.text : undefined;
    const clause = stmt.exportClause;
    if (!clause) {
      if (from) stars.push(from); // export * from '…'
      continue;
    }
    if (!ts.isNamedExports(clause)) continue;
    const spec = clause.elements.find((el) => el.name.text === exported);
    if (!spec) continue;
    const original = (spec.propertyName ?? spec.name).text;
    if (!from) return resolveBinding(ts, original, sf, opts, depth); // export { local as X }
    if (!from.startsWith('.')) return { reason: `it is re-exported from the package '${from}'` };
    const target = opts.readModule?.(sf.fileName, from);
    if (!target) return { reason: `its module '${from}' couldn't be read` };
    return resolveExport(ts, original, target, opts, depth + 1);
  }
  if (exported !== 'default' && declaresLocally(ts, exported, sf)) return { found: { name: exported, sf } };
  for (const from of stars) {
    if (!from.startsWith('.')) continue;
    const target = opts.readModule?.(sf.fileName, from);
    if (!target) continue;
    const r = resolveExport(ts, exported, target, opts, depth + 1);
    if (r.found) return r;
  }
  return { reason: `'${sf.fileName}' doesn't export \`${exported}\`` };
}

/** `...createMenuPresentationInputs()` — a core row factory (no arguments): its rows as a parsed array literal. */
function coreRowFactory(ts: TS, expr: Expression): { arr: TsNamespace.ArrayLiteralExpression; sf: SourceFile } | undefined {
  const e = unwrap(ts, expr);
  if (!ts.isCallExpression(e) || e.arguments.length > 0 || !ts.isIdentifier(e.expression)) return undefined;
  const source = CORE_ROW_FACTORY_SOURCES[e.expression.text];
  if (!source) return undefined;
  const sf = ts.createSourceFile(`core:${e.expression.text}.ts`, source, ts.ScriptTarget.Latest, true);
  const stmt = sf.statements[0];
  const init = stmt && ts.isVariableStatement(stmt) ? stmt.declarationList.declarations[0]?.initializer : undefined;
  return init && ts.isArrayLiteralExpression(init) ? { arr: init, sf } : undefined;
}

/**
 * The entries of a table: array literal elements, with `...SHARED` spreads flattened in (nested
 * up to a few levels) — a same-file `const` array, or one imported from a relative module when a
 * module reader is given. Anything that can't be read statically — a spread of a package import /
 * `Base.inputs`, a `.concat()` — is reported in `warnings` instead of being dropped silently
 * (review L-07).
 */
function tableEntries(
  ts: TS,
  init: Expression,
  sf: SourceFile,
  label: string,
  warnings: string[],
  opts: ExtractOptions,
  depth = 0,
): TableEntry[] {
  const resolved = resolveTableArray(ts, init, sf, opts);
  if (!resolved) {
    warnings.push(`${label} is \`${init.getText(sf)}\`, which isn't an array literal or a const array the generator can read; its rows are missing from the manifest`);
    return [];
  }
  const out: TableEntry[] = [];
  for (const el of resolved.arr.elements) {
    if (ts.isSpreadElement(el)) {
      const factory = coreRowFactory(ts, el.expression);
      if (factory) {
        out.push(...tableEntries(ts, factory.arr, factory.sf, label, warnings, opts, depth + 1));
        continue;
      }
      if (depth < 4 && resolveTableArray(ts, el.expression, resolved.sf, opts)) {
        out.push(...tableEntries(ts, el.expression, resolved.sf, label, warnings, opts, depth + 1));
      } else {
        warnings.push(`${label} spreads \`${el.expression.getText(resolved.sf)}\`, which the manifest generator can't read (use a const array in this file or a relative module); its rows are missing from the manifest`);
      }
      continue;
    }
    out.push({ el, sf: resolved.sf });
  }
  return out;
}

/** Extract manifest data for one class that declares `static inputs` and/or `static events`. */
export function extractBlissClass(ts: TS, cls: ClassLike, sf: SourceFile, opts: ExtractOptions = {}): ExtractedClass | undefined {
  const name = classNameOf(ts, cls);
  if (!name) return undefined;
  const inputsInit = staticMember(ts, cls, 'inputs');
  const eventsInit = staticMember(ts, cls, 'events');
  if (!inputsInit && !eventsInit) return undefined; // not a table-driven component

  const attributes: ExtractedAttribute[] = [];
  const members: ExtractedMember[] = [];
  const events: ExtractedEvent[] = [];
  const warnings: string[] = [];

  if (inputsInit) {
    for (const { el, sf: rowSf } of tableEntries(ts, inputsInit, sf, `${name}: static inputs`, warnings, opts)) {
      const row = resolveObjectLiteral(ts, el, rowSf);
      if (!row) {
        warnings.push(`${name}: static inputs row \`${el.getText(rowSf)}\` isn't an object literal or a same-file const object; it is missing from the manifest`);
        continue;
      }
      const { attribute, member } = extractInput(ts, row, rowSf);
      if (attribute) attributes.push(attribute);
      if (member) members.push(member);
    }
  }

  if (eventsInit) {
    for (const { el, sf: rowSf } of tableEntries(ts, eventsInit, sf, `${name}: static events`, warnings, opts)) {
      const event = extractEvent(ts, unwrap(ts, el), rowSf);
      if (event) events.push(event);
      else warnings.push(`${name}: static events entry \`${el.getText(rowSf)}\` can't be read; it is missing from the manifest`);
    }
  }

  return { name, hasInputTable: !!inputsInit, attributes, members, events, ...(warnings.length ? { warnings } : {}) };
}

/**
 * If `node` is a core `registerComponent('tag', Class, …)` call, return the tag
 * name and referenced class name. Core's registration (SPEC §12.3) replaces the
 * `customElements.define()` the stock analyzer recognizes, so without this the
 * component is never flagged as a custom element (no `tagName`, no
 * `custom-element-definition` export). The class argument may be wrapped in an
 * `as` cast (`Class as unknown as CustomElementConstructor`), so it is unwrapped.
 */
export function parseRegisterComponentCall(ts: TS, node: Node, opts: ExtractOptions = {}): ExtractedRegistration | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  if (!ts.isIdentifier(node.expression) || node.expression.text !== 'registerComponent') return undefined;
  const tagName = stringOf(ts, node.arguments[0]);
  const classArg = node.arguments[1] ? unwrap(ts, node.arguments[1]) : undefined;
  if (!tagName || !classArg) return undefined;
  if (!ts.isIdentifier(classArg)) {
    return { tagName, className: classArg.getText(), unresolved: 'the class argument is not an identifier' };
  }
  const local = classArg.text;
  // Declarations are matched by name, so an import alias is followed to the declared name
  // (web-grid: `import { GridElement as _GridElement } …; registerComponent('web-grid', _GridElement)`).
  const { found, reason } = resolveBinding(ts, local, node.getSourceFile(), opts);
  if (!found) return { tagName, className: local, unresolved: reason };
  return {
    tagName,
    className: found.name,
    ...(found.name !== local ? { localName: local } : {}),
    fileName: found.sf.fileName,
  };
}

/** Find every `registerComponent()` registration in a source file. */
export function extractRegistrations(ts: TS, sf: SourceFile, opts: ExtractOptions = {}): ExtractedRegistration[] {
  const out: ExtractedRegistration[] = [];
  const visit = (node: Node): void => {
    const reg = parseRegisterComponentCall(ts, node, opts);
    if (reg) out.push(reg);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Extract every table-driven component class in a source file. */
export function extractBlissClasses(ts: TS, sf: SourceFile, opts: ExtractOptions = {}): ExtractedClass[] {
  const out: ExtractedClass[] = [];
  const visit = (node: Node): void => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const meta = extractBlissClass(ts, node, sf, opts);
      if (meta) out.push(meta);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
