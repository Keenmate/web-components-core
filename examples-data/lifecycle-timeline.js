/**
 * The lifecycle page's timeline: every `<core-demo-lifecycle>` reports its hooks here
 * (`setHookSink`), and each chapter's demo draws them into its own log panel — sequence
 * number, milliseconds since the button press, the element, the hook. Shared by LC01–LC06.
 */
import { setHookSink } from '../examples-lifecycle-card.ts';

/** Timeline kind → kit log-line tone (callback / event: untoned, the name cell takes the kit name colour). */
const KIND_TONES = { action: 'action', note: 'muted', hook: 'info', error: 'err' };
const timelines = new Map();

setHookSink((el, hook, detail) => {
    const timeline = timelines.get(el.dataset.log);
    if (!timeline) return;
    if (hook === 'reinit-threw') timeline.error(el, 'reinit() threw', detail);
    else timeline.add('hook', el, `${hook}()`, detail);
});

/** A timeline drawing into `#<id>-log`. */
export function createTimeline(id) {
    const panel = document.getElementById(`${id}-log`);
    let sequence = 0;
    let startedAt = performance.now();
    const timeline = {
        id,
        get sequence() { return sequence; },
        add(kind, el, name, detail = '') {
            const line = document.createElement('div');
            line.className = KIND_TONES[kind] ? `log-line log-line--${KIND_TONES[kind]}` : 'log-line';
            const isMarker = kind === 'action' || kind === 'note';
            // The kit's timeline cells; the last one is the detail (a marker's text is its detail).
            const cells = [
                ['log-line__seq', `#${++sequence}`],
                ['log-line__time', kind === 'action' ? '' : `+${(performance.now() - startedAt).toFixed(1)}ms`],
                ['log-line__source', el ? el.id : ''],
                ...(isMarker ? [['', name]] : [['log-line__name', name], ['', detail]]),
            ];
            for (const [className, text] of cells) {
                const cell = document.createElement('span');
                if (className) cell.className = className;
                cell.textContent = text;
                line.append(cell);
            }
            panel.append(line);
            panel.scrollTop = panel.scrollHeight;
        },
        action(text) {
            startedAt = performance.now();
            timeline.add('action', null, `▶ ${text}`);
        },
        clear() {
            panel.replaceChildren();
            sequence = 0;
            startedAt = performance.now();
        },
        note: (text, el = null) => timeline.add('note', el, text),
        event: (el, name, detail) => timeline.add('event', el, name, detail),
        error: (el, name, detail) => timeline.add('error', el, name, detail),
    };
    timelines.set(id, timeline);
    return timeline;
}

let cardNumber = 0;

/** A card wired to a timeline: the ready event, its onReady twin and whenReady(). */
export function createCard(timeline, attributes = {}) {
    const el = document.createElement('core-demo-lifecycle');
    el.id = `${timeline.id}-${++cardNumber}`;
    el.dataset.log = timeline.id;
    for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
    el.addEventListener('ready', (event) => timeline.event(el, 'ready event', `detail.element === el: ${event.detail?.element === el}`));
    el.onReady = () => timeline.event(el, 'onReady twin', 'called with the detail');
    el.whenReady().then(() => timeline.event(el, 'whenReady()', 'resolved'));
    return el;
}

const matchesReadyState = (el) => {
    try {
        return el.matches(':state(ready)');
    } catch {
        return 'n/a';
    }
};

/** The `.css-readout` chips under a demo: the element's ready / destroyed / connected state, its inputs, and `extras`. */
export function showState(readoutId, el, extras = []) {
    const entries = el
        ? [
              ['isReady', el.isReady], ['[ready]', el.hasAttribute('ready')], [':state(ready)', matchesReadyState(el)],
              ['isDestroyed', el.isDestroyed], ['isConnected', el.isConnected],
              ['label', `"${el.label}"`], ['accent', el.accent], ...extras,
          ]
        : [['no element', '']];
    document.getElementById(readoutId).replaceChildren(...entries.map(([key, value]) => {
        const chip = document.createElement('code');
        const strong = document.createElement('b');
        strong.textContent = String(value);
        chip.append(`${key} `, strong);
        return chip;
    }));
}

/** A button: an action marker, the handler, a "returned" note, then the readout — again after the microtask and a frame. */
export function bindAction(buttonId, timeline, handler, refresh) {
    const button = document.getElementById(buttonId);
    button.addEventListener('click', () => {
        timeline.action(button.textContent.trim());
        handler();
        timeline.note('— handler returned (sync part done) —');
        refresh();
        queueMicrotask(refresh); // ready, coalesced writes
        requestAnimationFrame(() => requestAnimationFrame(refresh)); // removedCallback
    });
}

/** ↺ Start over: destroy() the card (silently — its hooks would log), clear the timeline, run the setup again. */
export function bindStartOver(buttonId, timeline, getElement, setup, refresh) {
    document.getElementById(buttonId).addEventListener('click', () => {
        const old = getElement();
        if (old) {
            delete old.dataset.log;
            old.destroy();
            old.remove();
        }
        timeline.clear();
        setup();
        refresh();
        queueMicrotask(refresh);
    });
}

const LABELS = ['Rebuilt', 'Renamed', 'Fresh label', 'Another one'];
let labelIndex = 0;
export const getNextLabel = () => LABELS[labelIndex++ % LABELS.length];
export const getNextAccent = (el) => ({ blue: 'green', green: 'amber', amber: 'blue' })[el.accent];
