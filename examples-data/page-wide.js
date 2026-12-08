/**
 * What the demos on the Page-wide controls page share (PG01–PG07): the console capture behind
 * their logs, the style read-out of a `<core-demo-pg>` card, and one "page-wide state changed"
 * signal, so a demo's read-out follows what another demo (or Reset page-wide state) changed.
 * Page plumbing — not part of any API shown on the page.
 */
import { appendLogLine } from '@keenmate/web-components-devkit/examples';
import { escapeHtml } from '@keenmate/web-components-core';
// The demo elements: registerComponent() runs as this module loads, so the registry entries exist
// and the markup is upgraded before any demo script reads them.
export { pgLogging } from '../examples-page-card.ts';

const PAGE_WIDE_CHANGE_EVENT = 'pg-page-wide-change';
const CONSOLE_METHODS = ['debug', 'info', 'warn', 'error', 'log'];
/** Console level → appendLogLine variant (debug stays plain). */
const LEVEL_VARIANT = { info: 'info', warn: 'warning', error: 'danger' };

/** Runs `fn` and returns every console line it produced (`%c` styling arguments left out). */
export function captureConsole(fn) {
    const lines = [];
    const originals = Object.fromEntries(CONSOLE_METHODS.map((method) => [method, console[method]]));
    for (const method of CONSOLE_METHODS) {
        console[method] = (...args) => {
            originals[method].apply(console, args);
            const [first, ...rest] = args;
            let text;
            if (typeof first === 'string' && first.includes('%c')) {
                const styleCount = first.split('%c').length - 1;
                text = `${first.replace(/%c/g, '')} ${rest.slice(styleCount).map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' ')}`;
            } else {
                text = args.map(String).join(' ');
            }
            // The logger emits debug() through console.log (as loglevel does) — label it as debug.
            lines.push({ level: method === 'log' ? 'debug' : method, text: text.trim() });
        };
    }
    try {
        fn();
    } finally {
        for (const method of CONSOLE_METHODS) console[method] = originals[method];
    }
    return lines;
}

/** A "▶ what the reader did" line. */
export function logAction(panel, text) {
    appendLogLine(panel, { name: `▶ ${text}` });
}

/** Runs `fn`, logging the action and every console line it produced. */
export function logConsoleOf(panel, text, fn) {
    logAction(panel, text);
    const lines = captureConsole(fn);
    if (lines.length === 0) appendLogLine(panel, { name: '(no console output)' });
    for (const { level, text: line } of lines) appendLogLine(panel, { name: level, detail: line, variant: LEVEL_VARIANT[level] });
}

/** `name: border … · background …` and its `<style>` slots in order, as read-out HTML (values escaped). */
export function describeCardStyles(element, name) {
    const root = element.shadowRoot;
    const card = root?.querySelector('.pg');
    if (!card) return `<b>${escapeHtml(name)}</b> (not upgraded)`;
    const style = getComputedStyle(card);
    const slots = [...root.querySelectorAll('style')].map((slot) => `${slot.className}: ${slot.textContent.trim()}`);
    return `<b>${escapeHtml(name)}</b> border ${escapeHtml(`${style.borderTopStyle} ${style.borderTopWidth} ${style.borderTopColor}`)} · background ${escapeHtml(style.backgroundColor)}`
        + `\n   style slots: ${escapeHtml(slots.length ? slots.join(' | ') : '(none)')}`;
}

/** Tells every demo's read-out that page-wide state changed. */
export function notifyPageWideChange() {
    document.dispatchEvent(new Event(PAGE_WIDE_CHANGE_EVENT));
}

/** Calls `fn` whenever page-wide state changed. */
export function onPageWideChange(fn) {
    document.addEventListener(PAGE_WIDE_CHANGE_EVENT, fn);
}
