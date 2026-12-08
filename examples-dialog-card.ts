/**
 * `<core-demo-modal>` — a demo component with its own modal panel (like a date picker's centered
 * modal) for the dialogs page (SPEC §12.19), WITHOUT pulling in one of the KM components.
 *
 * The panel lives in its shadow root; `open()` calls `startModalSession()` (inert page, Tab trap,
 * focus in / back, Escape / Back / backdrop → `dismissCallback`), every close path ends the session.
 * The panel opens a dropdown of its own (`createPopover`, kept inside the panel so it isn't inert):
 * Escape closes the dropdown first, the panel on the second press.
 *
 * `backdrop="false"` opens without a backdrop. Events (bubbling, for the page's event log):
 * `panel-open`, `panel-close` (`{ how }`), `dropdown-close` (`{ reason }`).
 *
 * Its CSS is the element's own (shadow) CSS; fallbacks follow the base-css-variables contract.
 * Demo-only — not part of the published package.
 */
import { startModalSession, Z_INDEX } from './src/index.js';
import { createPopover } from './src/positioning/index.js';

type ModalSession = ReturnType<typeof startModalSession>;
type Popover = ReturnType<typeof createPopover>;

const MODAL_CSS = `
    /* Fallbacks = the base-css-variables contract (defaults + formulas on the demo's own surface token). */
    :host { display: inline-block;
            --demo-main-bg: var(--base-main-bg, light-dark(#ffffff, #1e293b));
            --demo-border-color: var(--base-border-color, light-dark(oklch(from var(--demo-main-bg) calc(l - 0.096) c h), oklch(from var(--demo-main-bg) calc(l + 0.192) c h))); }
    .panel { position: fixed; top: 50%; left: 50%; translate: -50% -50%; z-index: ${Z_INDEX.modal};
             box-sizing: border-box; width: min(26rem, calc(100vw - 2rem)); padding: 1rem;
             background: var(--base-elevated-bg, light-dark(oklch(from var(--demo-main-bg) calc(l - 0.03) c h), oklch(from var(--demo-main-bg) calc(l + 0.06) c h))); color: var(--base-text-color-1, light-dark(#334155, #f1f5f9));
             border: 1px solid var(--demo-border-color); border-radius: 8px; box-shadow: 0 12px 40px light-dark(rgb(0 0 0 / .25), rgb(0 0 0 / .6)); }
    .panel[hidden] { display: none; }
    .panel h3 { margin: 0 0 .75rem; font-size: 1.1rem; }
    .row { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: .75rem; justify-content: flex-end; }
    input { width: 100%; box-sizing: border-box; padding: .4rem; font: inherit; }
    button { font: inherit; padding: .35rem .75rem; }
    .dropdown { display: none; z-index: ${Z_INDEX.dropdown}; min-width: 12rem; padding: .25rem;
                background: var(--base-dropdown-bg, var(--demo-main-bg)); color: inherit;
                border: 1px solid var(--demo-border-color); border-radius: 6px; box-shadow: 0 6px 18px light-dark(rgb(0 0 0 / .2), rgb(0 0 0 / .5)); }
    .dropdown.is-open { display: block; }
    .dropdown button { display: block; width: 100%; text-align: start; padding: .4rem .6rem; border: 0; background: none; font: inherit; color: inherit; cursor: pointer; }
    .dropdown button:hover, .dropdown button:focus-visible { background: var(--base-hover-bg, light-dark(color-mix(in oklch, oklch(from var(--demo-main-bg) calc(l - 0.45) c h) 14%, transparent), color-mix(in oklch, oklch(from var(--demo-main-bg) calc(l + 0.45) c h) 28%, transparent))); }
`;

export class CoreDemoModal extends HTMLElement {
  #session: ModalSession | null = null;
  #popover: Popover | null = null;

  connectedCallback(): void {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${MODAL_CSS}</style>
        <button type="button" id="open">Open the component's panel</button>
        <div class="panel" id="panel" hidden aria-labelledby="title">
            <h3 id="title">Booking details</h3>
            <label>Guest name <input id="name" value="Jana Nováková"></label>
            <div class="row">
                <button type="button" id="room">Room type ▾</button>
                <button type="button" id="cancel">Cancel</button>
                <button type="button" id="ok">OK</button>
            </div>
            <div class="dropdown" id="dropdown" role="listbox">
                <button type="button" role="option">Single</button>
                <button type="button" role="option">Double</button>
                <button type="button" role="option">Suite</button>
            </div>
        </div>`;
    const getPart = (id: string) => root.getElementById(id) as HTMLElement;
    getPart('open').onclick = () => this.open();
    getPart('cancel').onclick = () => this.close('cancel button');
    getPart('ok').onclick = () => this.close('OK button');
    // The dropdown lives INSIDE the panel, so it isn't made inert.
    const popover = createPopover({
      reference: getPart('room'), panel: getPart('dropdown'), container: getPart('panel'),
      shouldKeepMounted: true, visibleClass: 'is-open', placement: 'bottom-start',
      shouldCloseOnEscape: true, shouldCloseOnOutsideClick: true,
      onClose: (reason) => this.#notify('dropdown-close', { reason }),
    });
    this.#popover = popover;
    getPart('room').onclick = () => (popover.isOpen ? popover.close() : popover.open());
    getPart('dropdown').onclick = (event) => {
      const option = (event.target as Element).closest('button');
      if (!option) return;
      getPart('room').textContent = `${option.textContent} ▾`;
      popover.close();
      getPart('room').focus();
    };
  }

  open(): void {
    const root = this.shadowRoot!;
    const panel = root.getElementById('panel') as HTMLElement;
    panel.hidden = false;
    this.#session = startModalSession(panel, {
      backdrop: this.getAttribute('backdrop') !== 'false',
      dismissCallback: (reason) => this.close(`dismissCallback('${reason}')`),
      trigger: root.getElementById('open') as HTMLElement,
    });
    this.#notify('panel-open', {});
  }

  close(how: string): void {
    if (!this.#session) return;
    this.#popover?.close();
    (this.shadowRoot!.getElementById('panel') as HTMLElement).hidden = true;
    this.#session.end();
    this.#session = null;
    this.#notify('panel-close', { how });
  }

  #notify(name: string, detail: Record<string, unknown>): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true }));
  }
}

customElements.define('core-demo-modal', CoreDemoModal);
