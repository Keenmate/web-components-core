/**
 * The inputs page's demo helpers: how a value, an attribute and a hook call read in a log,
 * and a recorder for the `hook` events the demo elements (examples-inputs-card.ts) emit.
 * Shared by IN01–IN06.
 */

/** A value as the log shows it: JSON, a callback as `ƒ (callback)`. */
export const formatValue = (value) => {
    if (typeof value === 'function') return 'ƒ (callback)';
    if (value === undefined) return 'undefined';
    return JSON.stringify(value);
};

/** An attribute as the log shows it: `null (absent)` when it isn't there. */
export const formatAttribute = (value) => (value === null ? 'null (absent)' : JSON.stringify(value));

/** A `hook` event detail → `reinit()` / `update({ caption: "B" })`. */
export const describeHook = ({ hook, partial }) =>
    hook === 'reinit'
        ? 'reinit()'
        : `update({ ${Object.entries(partial).map(([key, value]) => `${key}: ${formatValue(value)}`).join(', ')} })`;

/** The `hook` events `el` emits while `callback` (sync or async) runs; it gets the live list. */
export async function recordHooks(el, callback) {
    const calls = [];
    const handleHook = (event) => calls.push(event.detail);
    el.addEventListener('hook', handleHook);
    try {
        await callback(calls);
    } finally {
        el.removeEventListener('hook', handleHook);
    }
    return calls;
}
