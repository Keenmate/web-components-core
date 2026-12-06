/**
 * What opens a component's panel from its input (`open-trigger`; web-multiselect, web-daterangepicker,
 * web-grid's dropdown cells):
 * - `focus` — focusing the input (Tab, a `<label>` click), a press on it, typing;
 * - `typing` — only typing (or an explicit gesture such as the panel's own button), not focus or a press;
 * - `manual` — only deliberate gestures / the API (`open()`).
 * The value list of the input: `toEnum(OPEN_TRIGGERS, { default: 'focus' })`. The behaviour stays the component's.
 */
export const OPEN_TRIGGERS = ['focus', 'typing', 'manual'] as const;

/** One {@link OPEN_TRIGGERS} value. */
export type OpenTrigger = (typeof OPEN_TRIGGERS)[number];
