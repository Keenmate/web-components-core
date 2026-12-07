import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { extractBlissClasses, extractRegistrations, type ExtractedClass } from './extract.js';

function parse(source: string): ExtractedClass[] {
  const sf = ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest, /* setParentNodes */ true);
  return extractBlissClasses(ts, sf);
}

function registrations(source: string): ReturnType<typeof extractRegistrations> {
  const sf = ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest, /* setParentNodes */ true);
  return extractRegistrations(ts, sf);
}

describe('extractBlissClasses', () => {
  it('ignores classes with no static inputs/events table', () => {
    expect(parse(`class Plain extends HTMLElement {}`)).toEqual([]);
  });

  it('extracts attribute + member from an inline inputs table', () => {
    const [cls] = parse(`
      class Widget extends BlissElement {
        static inputs = [
          { configKey: 'selectionMode', attribute: 'selection-mode',
            converter: toEnum(['single', 'multiple'], { default: 'single' }),
            description: 'How many options can be picked.' },
        ];
      }
    `);
    expect(cls!.name).toBe('Widget');
    expect(cls!.attributes).toEqual([
      {
        name: 'selection-mode',
        fieldName: 'selectionMode',
        type: { text: "'single' | 'multiple'" },
        default: "'single'",
        description: 'How many options can be picked.',
      },
    ]);
    expect(cls!.members[0]).toMatchObject({
      kind: 'field',
      name: 'selectionMode',
      privacy: 'public',
      attribute: 'selection-mode',
      type: { text: "'single' | 'multiple'" },
      description: 'How many options can be picked.',
    });
  });

  it('maps each converter to a type and captures defaults + shouldReflect', () => {
    const [cls] = parse(`
      class W extends BlissElement {
        static inputs = [
          { configKey: 'height', attribute: 'height', converter: toInt({ default: 50 }) },
          { configKey: 'ratio', attribute: 'ratio', converter: toFloat() },
          { configKey: 'label', attribute: 'label', converter: toText({ default: 'hi' }) },
          { configKey: 'hint', attribute: 'hint', converter: toText({ isNullable: true }) },
          { configKey: 'disabled', attribute: 'disabled', converter: toBool('presence'), shouldReflect: true },
          { configKey: 'state', attribute: 'state', converter: toBool('tristate') },
          { configKey: 'tags', attribute: 'tags', converter: toList() },
          { configKey: 'options', converter: toObjectArray() },
          { configKey: 'meta', converter: toObject() },
          { configKey: 'onPick', converter: toFunction() },
        ];
      }
    `);
    const byKey = Object.fromEntries(cls!.members.map((m) => [m.name, m]));
    expect(byKey.height!.type).toEqual({ text: 'number' });
    expect(byKey.height!.default).toBe('50');
    expect(byKey.ratio!.type).toEqual({ text: 'number' });
    expect(byKey.label!.type).toEqual({ text: 'string' });
    expect(byKey.label!.default).toBe("'hi'");
    expect(byKey.hint!.type).toEqual({ text: 'string | null' });
    expect(byKey.disabled!.type).toEqual({ text: 'boolean' });
    expect(byKey.disabled!.reflects).toBe(true);
    expect(byKey.state!.type).toEqual({ text: 'boolean | null' });
    expect(byKey.tags!.type).toEqual({ text: 'string[]' });
    expect(byKey.options!.type).toEqual({ text: 'unknown[]' });
    expect(byKey.meta!.type).toEqual({ text: 'object' });
    expect(byKey.onPick!.type).toEqual({ text: 'Function | null' });
    // property-only inputs (no attribute) produce a member but no attribute
    expect(cls!.attributes.map((a) => a.name)).not.toContain('options');
    expect(byKey.options!.attribute).toBeUndefined();
  });

  it('follows an identifier to a const table and unwraps `as const`', () => {
    const [cls] = parse(`
      const INPUTS = [
        { configKey: 'height', attribute: 'height', converter: toInt({ default: 10 }) },
      ] as const;
      class W extends BlissElement {
        static inputs = INPUTS;
      }
    `);
    expect(cls!.members[0]).toMatchObject({ name: 'height', type: { text: 'number' }, default: '10' });
  });

  it('a doc-only `type` field overrides the converter-derived type', () => {
    const [cls] = parse(`
      class W extends BlissElement {
        static inputs = [
          { configKey: 'onPick', converter: toFunction(),
            type: '(node: TreeNode<T>) => boolean' },
          { configKey: 'render', converter: toFunction(),
            type: '(g: string) => string | HTMLElement' },
        ];
      }
    `);
    const byKey = Object.fromEntries(cls!.members.map((m) => [m.name, m]));
    expect(byKey.onPick!.type).toEqual({ text: '(node: TreeNode<T>) => boolean' });
    expect(byKey.render!.type).toEqual({ text: '(g: string) => string | HTMLElement' });
  });

  it('reads description from a leading comment when no description field', () => {
    const [cls] = parse(`
      class W extends BlissElement {
        static inputs = [
          /** The visible label. */
          { configKey: 'label', attribute: 'label', converter: toText() },
        ];
      }
    `);
    expect(cls!.members[0]!.description).toBe('The visible label.');
  });

  it('captures row-level default and deprecated', () => {
    const [cls] = parse(`
      class W extends BlissElement {
        static inputs = [
          { configKey: 'x', attribute: 'x', converter: toInt(), default: 7, deprecated: 'use y' },
        ];
      }
    `);
    expect(cls!.members[0]!.default).toBe('7');
    expect(cls!.members[0]!.deprecated).toBe('use y');
  });

  it('resolves a toEnum union through `as const` and a shared const of members', () => {
    const [cls] = parse(`
      const PLACEMENTS = ['top', 'bottom'] as const;
      class W extends BlissElement {
        static inputs = [
          { configKey: 'mode', attribute: 'mode', converter: toEnum(['a', 'b'] as const, { default: 'a' }) },
          { configKey: 'place', attribute: 'place', converter: toEnum(PLACEMENTS, { default: 'top' }) },
        ];
      }
    `);
    const byKey = Object.fromEntries(cls!.members.map((m) => [m.name, m]));
    expect(byKey.mode!.type).toEqual({ text: "'a' | 'b'" }); // as const array
    expect(byKey.place!.type).toEqual({ text: "'top' | 'bottom'" }); // shared const identifier
  });

  it("resolves core's value lists imported from the package (any subpath, aliased) to their runtime values", () => {
    const [cls] = parse(`
      import { OPEN_TRIGGERS, VALUE_FORMATS as FORMATS } from '@keenmate/web-components-core';
      import { PLACEMENTS } from '@keenmate/web-components-core/positioning';
      import { SEARCH_MATCHES } from './somewhere-else.js';
      const SUBSET = ['auto', 'floating'] as const satisfies readonly Presentation[];
      class W extends BlissElement {
        static inputs = [
          { configKey: 'openTrigger', attribute: 'open-trigger', converter: toEnum(OPEN_TRIGGERS, { default: 'focus' }) },
          { configKey: 'valueFormat', attribute: 'value-format', converter: toEnum(FORMATS, { default: 'json' }) },
          { configKey: 'placement', attribute: 'placement', converter: toEnum(PLACEMENTS, { isNullable: true }) },
          { configKey: 'presentation', attribute: 'presentation', converter: toEnum(SUBSET, { default: 'auto' }) },
          { configKey: 'searchMatch', attribute: 'search-match', converter: toEnum(SEARCH_MATCHES, { default: 'contains' }) },
        ];
      }
    `);
    const byKey = Object.fromEntries(cls!.members.map((m) => [m.name, m]));
    expect(byKey.openTrigger!.type).toEqual({ text: "'focus' | 'typing' | 'manual'" });
    expect(byKey.valueFormat!.type).toEqual({ text: "'json' | 'text' | 'array'" });
    expect(byKey.placement!.type!.text).toMatch(/^'top' \| 'top-start' .* \| 'left-end' \| null$/);
    expect(byKey.presentation!.type).toEqual({ text: "'auto' | 'floating'" }); // a local subset (satisfies)
    expect(byKey.searchMatch!.type).toEqual({ text: 'string' }); // not core's package: unknown
  });

  it('extracts events from bare names and EventDef objects', () => {
    const [cls] = parse(`
      class W extends BlissElement {
        static events = [
          'select',
          { name: 'change', description: 'Selection changed.', deprecated: true },
        ];
      }
    `);
    expect(cls!.events).toEqual([
      { name: 'select' },
      { name: 'change', description: 'Selection changed.', deprecated: true },
    ]);
  });
});

describe('extractRegistrations', () => {
  it('finds registerComponent() calls, unwrapping an as-cast class argument', () => {
    expect(
      registrations(`
        class WebMultiSelect extends BlissElement {}
        registerComponent('web-multiselect', WebMultiSelect as unknown as CustomElementConstructor, {
          config: { name: 'x', version: '1' },
        });
      `),
    ).toEqual([{ tagName: 'web-multiselect', className: 'WebMultiSelect', fileName: 'test.ts' }]);
  });

  it('ignores non-registerComponent calls and calls with a non-literal tag', () => {
    expect(
      registrations(`
        define('web-x', Foo);
        registerComponent(tagVar, Foo);
      `),
    ).toEqual([]);
  });
});

describe('core row factories', () => {
  it('reads `...createMenuPresentationInputs()` (a package import) as its rows: menu-presentation / menu-side enums', () => {
    const [cls] = parse(`
      import { createMenuPresentationInputs } from '@keenmate/web-components-core/menu';
      class X extends BlissElement {
        static inputs = [{ configKey: 'a', attribute: 'a', converter: toInt() }, ...createMenuPresentationInputs()];
      }
    `);
    expect(cls!.warnings ?? []).toEqual([]);
    const attrs = Object.fromEntries(cls!.attributes.map((a) => [a.name, a]));
    expect(Object.keys(attrs)).toEqual(['a', 'menu-presentation', 'menu-side']);
    expect(attrs['menu-presentation']!.fieldName).toBe('menuPresentation');
    expect(attrs['menu-presentation']!.type?.text).toBe("'auto' | 'floating' | 'sheet' | 'drawer'");
    expect(attrs['menu-presentation']!.default).toBe("'auto'");
    expect(attrs['menu-side']!.description).toContain("'drawer'");
  });
});
