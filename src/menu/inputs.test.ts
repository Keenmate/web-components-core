import { afterEach, describe, it, expect } from 'vitest';
import { BlissElement } from '../element/bliss-element.js';
import { createMenuPresentationInputs, getMenuPresentationOptions } from './inputs.js';
import { captureConsole, cleanup, mount, resetPageState } from '../testing/index.js';

class MenuHost extends BlissElement {
  protected static override inputs = [...createMenuPresentationInputs()];
  /** What the host passes to openMenu(). */
  menuOptions() {
    return getMenuPresentationOptions(this.config);
  }
}
customElements.define('zz-menu-host', MenuHost);

afterEach(() => {
  cleanup();
  resetPageState();
});

describe('createMenuPresentationInputs (the standard menu-host inputs)', () => {
  it('menu-presentation / menu-side parse into the config; defaults auto / start; invalid keeps the previous value', async () => {
    const el = await mount<MenuHost & Record<string, unknown>>('zz-menu-host');
    expect(el.menuOptions()).toEqual({ presentation: 'auto', side: 'start' });
    el.setAttribute('menu-presentation', 'drawer');
    el.setAttribute('menu-side', 'end');
    await el.whenSettled();
    expect(el.menuOptions()).toEqual({ presentation: 'drawer', side: 'end' });
    const log = captureConsole(['warn']);
    el.setAttribute('menu-presentation', 'sideways');
    await el.whenSettled();
    expect(el.menuPresentation).toBe('drawer');
    expect(log.lines('warn')).toEqual([expect.stringContaining('rejected invalid value for attribute menu-presentation="sideways"')]);
    el.menuPresentation = 'floating';
    await el.whenSettled();
    expect(el.menuOptions().presentation).toBe('floating');
  });
});
