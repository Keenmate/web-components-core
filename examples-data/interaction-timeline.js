/**
 * The timeline every demo on the Events & interaction page writes into (IA01–IA04).
 *
 * A timeline is a `.log-panel` (`id="demo-<code>-log"`): one line per step, in the kit's timeline
 * cells — a sequence number, the element it came from, what ran and its detail. The demo elements
 * (examples-interaction-card.ts) report their own steps through the trace sink; a demo's script
 * adds what the page saw (listeners, twins, results). A press on one of the demo's buttons adds a
 * ▶ marker first, and an error core logs (console.error) lands in the timeline the reader last
 * touched. Page plumbing — not part of any API shown on the page.
 */
import { setTraceSink } from '../examples-interaction-card.ts';

/** Timeline kind → kit log-line tone (callback / event: untoned, the name cell takes the kit name colour). */
const KIND_TONE = { action: 'action', note: 'muted', hook: 'info', error: 'err' };
/** Buttons that act on the controls or the log, never on the demo: no ▶ marker. */
const UNMARKED_BUTTONS = '[data-kmwc-clear], [data-kmwc-reset]';

const timelines = new Map();
let activeTimeline = null;

class Timeline {
    #sequence = 0;

    constructor(code) {
        this.list = document.getElementById(`demo-${code}-log`);
        timelines.set(code, this);
        const card = this.list.closest('.card');
        // Errors core logs go to the section the reader last touched.
        card.addEventListener('pointerdown', () => { activeTimeline = this; }, true);
        card.addEventListener('keydown', () => { activeTimeline = this; }, true);
        // A ▶ marker for each press on the demo's buttons, before the button does anything.
        card.addEventListener('click', (event) => {
            const button = event.target.closest?.('.controls button');
            if (button && !button.matches(UNMARKED_BUTTONS)) this.action(button.textContent.trim());
        }, true);
    }

    add(kind, element, what, detail = '') {
        if (!this.list.childElementCount) this.#sequence = 0; // Clear log starts the count again
        const line = document.createElement('div');
        line.className = KIND_TONE[kind] ? `log-line log-line--${KIND_TONE[kind]}` : 'log-line';
        const isMarker = kind === 'action' || kind === 'note';
        // Kit timeline cells (no element → no source column); the LAST child is the detail
        // (a marker's text is its detail).
        const cells = [
            ['log-line__seq', `#${++this.#sequence}`],
            ...(element ? [['log-line__source', element.id]] : []),
            ...(isMarker ? [['', what]] : [['log-line__name', what], ['', detail]]),
        ];
        for (const [className, text] of cells) {
            const span = document.createElement('span');
            if (className) span.className = className;
            span.textContent = text;
            line.append(span);
        }
        this.list.append(line);
        this.list.scrollTop = this.list.scrollHeight;
    }

    action(text) { activeTimeline = this; this.add('action', null, `▶ ${text}`); }

    note(text, element = null) { this.add('note', element, text); }
}

/** The timeline of the demo whose log is `#demo-<code>-log` (the demo elements' `data-log="<code>"`). */
export function createTimeline(code) {
    return new Timeline(code);
}

setTraceSink((element, kind, what, detail) => timelines.get(element.dataset.log)?.add(kind, element, what, detail));

const originalError = console.error;
console.error = (...args) => {
    originalError.apply(console, args);
    // A `%c` in the first argument consumes one CSS argument each; leave those out.
    const styledCount = typeof args[0] === 'string' ? (args[0].match(/%c/g) ?? []).length : 0;
    const text = [args[0], ...args.slice(1 + styledCount)].filter((arg) => typeof arg === 'string').join(' ').replace(/%c/g, '').trim();
    const error = args.find((arg) => arg instanceof Error);
    activeTimeline?.add('error', null, 'console.error', `${text}${error ? ` — ${error.message}` : ''}`);
};

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A detail as one line: an object as JSON. */
export const describe = (detail) => (detail && typeof detail === 'object' ? JSON.stringify(detail) : String(detail));

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * A sonar ping on an element: a ring grows out of its edge and fades (1 s). Pings fired in quick
 * succession from one pinger are staggered 250 ms apart, so a path reads in order.
 */
export function createPinger() {
    let hop = 0;
    let lastHopTime = 0;
    return (target) => {
        const now = performance.now();
        if (now - lastHopTime > 400) hop = 0;
        lastHopTime = now;
        target.animate([
            { outline: '3px solid #f59e0b', outlineOffset: '0px' },
            { outline: '1px solid transparent', outlineOffset: '12px' },
        ], {
            duration: reducedMotion.matches ? 1 : 1000,
            delay: reducedMotion.matches ? 0 : hop++ * 250,
            easing: 'ease-out',
        });
    };
}
