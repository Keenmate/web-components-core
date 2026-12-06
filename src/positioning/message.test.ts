import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./anchor.js', () => ({ anchor: vi.fn(() => ({ update: vi.fn(), destroy: vi.fn() })) }));
vi.mock('../dom/announce.js', () => ({ announce: vi.fn() }));

import { anchor } from './anchor.js';
import { announce } from '../dom/announce.js';
import { createMessage, MESSAGE_VARIANTS } from './index.js';
import { cleanup, nextFrame, nextTask, resetPageState } from '../testing/index.js';

let host: HTMLElement;
let slot: HTMLElement;

beforeEach(() => {
  host = document.createElement('div');
  slot = document.createElement('div');
  host.append(slot);
  document.body.append(host);
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(anchor).mockClear();
  vi.mocked(announce).mockClear();
  host.remove();
  cleanup();
  resetPageState();
});

const settle = async () => { await nextFrame(); await nextTask(); };

describe('createMessage', () => {
  it('MESSAGE_VARIANTS lists the four status roles', () => {
    expect([...MESSAGE_VARIANTS]).toEqual(['info', 'success', 'warning', 'danger']);
  });

  it('inline: appends to the container, a string is plain text, default variant info, stays shown', () => {
    vi.useFakeTimers();
    const message = createMessage(host, { prefix: 'drp', mode: 'inline', container: slot });
    message.show('<b>Max</b> 7 nights');
    const el = slot.querySelector('.drp__message') as HTMLElement;
    expect(el.classList).toContain('drp__message--info');
    expect(el.classList).toContain('drp__message--visible');
    expect(el.querySelector('.drp__message-text')!.textContent).toBe('<b>Max</b> 7 nights');
    expect(el.querySelector('b')).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(message.isShown).toBe(true);
  });

  it('an element is rich content; show() replaces the current message', () => {
    const message = createMessage(host, { prefix: 'drp', mode: 'inline', container: slot });
    message.show('first');
    const rich = document.createElement('span');
    rich.innerHTML = 'Keep <b>this</b>?';
    message.show(rich, { variant: 'warning' });
    expect(slot.querySelectorAll('.drp__message')).toHaveLength(1);
    expect(slot.querySelector('.drp__message-text b')!.textContent).toBe('this');
    expect(message.element!.classList).toContain('drp__message--warning');
  });

  it('announces the text: assertive for danger / warning, polite otherwise', () => {
    const message = createMessage(host, { prefix: 'ms', mode: 'inline', container: slot });
    message.show('Saved', { variant: 'success' });
    expect(announce).toHaveBeenLastCalledWith('Saved', { politeness: 'polite' });
    message.show('Blocked', { variant: 'danger' });
    expect(announce).toHaveBeenLastCalledWith('Blocked', { politeness: 'assertive' });
    message.show('Careful', { variant: 'warning' });
    expect(announce).toHaveBeenLastCalledWith('Careful', { politeness: 'assertive' });
  });

  it('actions: escaped buttons with data-action / data-id; a click runs actionCallback with the item, then hides', async () => {
    const actionCallback = vi.fn();
    const message = createMessage(host, { prefix: 'drp', mode: 'inline', container: slot, actionCallback });
    const item = { id: 'select-available', text: 'Select <available> dates', isDanger: true };
    message.show('Some days are unavailable.', { variant: 'warning', actions: [item, { id: 'gone', text: 'x', isVisible: false }] });
    const buttons = slot.querySelectorAll<HTMLButtonElement>('.drp__message-actions button');
    expect(buttons).toHaveLength(1);
    const button = buttons[0]!;
    expect(button.textContent).toBe('Select <available> dates');
    expect(button.dataset.action).toBe('custom');
    expect(button.dataset.id).toBe('select-available');
    expect(button.classList).toContain('drp__message-action--danger');
    button.click();
    expect(actionCallback).toHaveBeenCalledWith(button, expect.any(MouseEvent), item);
    expect(message.isShown).toBe(false);
    await settle();
    expect(slot.querySelector('.drp__message')).toBeNull();
  });

  it('a [data-action] inside element content runs actionCallback with item null; shouldHideOnAction false keeps it', () => {
    const actionCallback = vi.fn();
    const message = createMessage(host, { prefix: 'ms', mode: 'inline', container: slot, actionCallback, shouldHideOnAction: false });
    const rich = document.createElement('span');
    rich.innerHTML = 'Undo? <a data-action="custom" data-id="undo">Undo</a>';
    message.show(rich);
    const link = slot.querySelector<HTMLElement>('[data-id="undo"]')!;
    link.click();
    expect(actionCallback).toHaveBeenCalledWith(link, expect.any(MouseEvent), null);
    expect(message.isShown).toBe(true);
  });

  it('inline: the close button carries the label + icon and hides; a click elsewhere does not', () => {
    const message = createMessage(host, {
      prefix: 'drp', mode: 'inline', container: slot,
      closeButton: { getLabelCallback: () => 'Zavřít', getIconCallback: () => '<span class="x"></span>' },
    });
    message.show('Hello');
    message.element!.querySelector<HTMLElement>('.drp__message-text')!.click();
    expect(message.isShown).toBe(true);
    const close = slot.querySelector<HTMLButtonElement>('.drp__message-close')!;
    expect(close.getAttribute('aria-label')).toBe('Zavřít');
    expect(close.querySelector('.x')).not.toBeNull();
    close.click();
    expect(message.isShown).toBe(false);
  });

  it('autoHideMs hides after the delay', () => {
    vi.useFakeTimers();
    const message = createMessage(host, { prefix: 'drp', mode: 'inline', container: slot });
    message.show('Bye', { autoHideMs: 500 });
    vi.advanceTimersByTime(499);
    expect(message.isShown).toBe(true);
    vi.advanceTimersByTime(1);
    expect(message.isShown).toBe(false);
  });

  it('floating: anchored to the anchor (bottom, freeze), visible next frame, a tap dismisses, 3 s default', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const field = document.createElement('div');
    host.append(field);
    const message = createMessage(host, { prefix: 'ms', mode: 'floating', anchor: field, container: host });
    message.show('Removed 3 items', { placement: 'top-start' });
    const el = message.element!;
    expect(el.parentElement).toBe(host);
    expect(anchor).toHaveBeenCalledWith(el, field, expect.objectContaining({
      placement: 'top-start',
      lockPlacement: 'freeze',
      matchWidth: false,
      maxWidth: { padding: 8, cap: 'var(--ms-message-max-width, 100vw)' },
    }));
    await nextFrame();
    expect(el.classList).toContain('ms__message--visible');
    el.click();
    expect(message.isShown).toBe(false);
    expect(vi.mocked(anchor).mock.results[0]!.value.destroy).toHaveBeenCalled();

    message.show('Again');
    vi.advanceTimersByTime(3000);
    expect(message.isShown).toBe(false);
  });

  it('floating matchWidth is passed to anchor()', () => {
    const message = createMessage(host, { prefix: 'ms', mode: 'floating', anchor: host, container: host, matchWidth: 'min' });
    message.show('Wide');
    expect(anchor).toHaveBeenCalledWith(message.element, host, expect.objectContaining({ matchWidth: 'min' }));
  });

  it('floating + isPinnedCallback true: pinned class, not anchored', () => {
    const message = createMessage(host, { prefix: 'ms', mode: 'floating', anchor: host, container: host, isPinnedCallback: () => true });
    message.show('Pinned');
    expect(message.element!.classList).toContain('ms__message--pinned');
    expect(anchor).not.toHaveBeenCalled();
  });

  it('isDismissible false: no close button inline, a tap does not dismiss a floating one; actions still hide', () => {
    const inline = createMessage(host, {
      prefix: 'drp', mode: 'inline', container: slot, actionCallback: () => {},
      closeButton: { getLabelCallback: () => 'Close' },
    });
    inline.show('Stay', { isDismissible: false, actions: [{ id: 'ok', text: 'OK' }] });
    expect(slot.querySelector('.drp__message-close')).toBeNull();
    slot.querySelector<HTMLElement>('[data-id="ok"]')!.click();
    expect(inline.isShown).toBe(false);

    const floating = createMessage(host, { prefix: 'ms', mode: 'floating', anchor: host, container: host });
    floating.show('Stay', { isDismissible: false, autoHideMs: 0 });
    floating.element!.click();
    expect(floating.isShown).toBe(true);
    floating.hide();
    expect(floating.isShown).toBe(false);
  });

  it('destroy removes the message at once', () => {
    const message = createMessage(host, { prefix: 'drp', mode: 'inline', container: slot });
    message.show('x');
    message.destroy();
    expect(slot.querySelector('.drp__message')).toBeNull();
    expect(message.isShown).toBe(false);
  });
});
