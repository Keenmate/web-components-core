import { test, expect, devices, loadFixture, getRecordedCalls, expectUnchanged } from './fixtures';
import type { Page } from './fixtures';

/**
 * Environment facts + responsive rules (SPEC §6.7, core /environment, /overlay presentation).
 *
 * Covered:
 *   - getEnvironment()/classifyDevice(): mouse = desktop at any width, breakpoint follows width;
 *     touch emulation (iPad portrait = tablet device in the mobile bucket, iPhone 13 = mobile/mobile)
 *   - observeEnvironment (discrete, only on a category flip) vs observeViewport (every size change)
 *   - window.components.breakpoints moves the lines globally; null restores the bucket
 *   - resolvePresentation: map per device class, defaults, forced mode
 *   - instance responsive map: breakpoint axis, device entry beats breakpoint entry, base shows
 *     through when no entry applies, reinit on an on:'reinit' key
 *   - precedence page map → page callback → tag map → tag callback → explicit attribute →
 *     instance map → instance callback, key by key; overrides never reflect; instance null =
 *     ignore page rules; dropping a layer restores the base; page rules don't leak across tags
 *   - an instance callback on a custom width re-runs on the continuous channel, update() only
 *     when the result changed, dropped keys restore the base
 *
 * Each test navigates fresh, so page-wide window.components.responsive* never carries over;
 * the precedence test additionally clears them and asserts the reset.
 *
 * Fixtures: test/environment.html, test/responsive.html
 * (both carry the viewport meta tag so touch emulation applies — SPEC §12.7).
 */

const ENV = 'environment';
const RESP = 'responsive';

async function open(page: Page, area: string): Promise<void> {
  await loadFixture(page, area);
}

type Snap = { device: string; breakpoint: string; isTouchPrimary: boolean; width: number };
type Fx = {
  snapshot(): Snap;
  sim(name: string): unknown;
  classifyDevice(env: unknown): string;
  resolvePresentation(mode: string, env: unknown, map?: Record<string, string>): string;
  getEnvironment(): unknown;
  probe: { base: Record<string, unknown> | null };
  widthCallback: unknown;
};
type El = HTMLElement & Record<string, unknown> & {
  responsiveCallback: unknown;
  whenSettled(): Promise<void>;
};

const snapshot = (page: Page) => page.evaluate(() => (window as any).fixture.fx.snapshot());
/** How often each environment channel's callback ran (test/environment.html records them). */
const counts = async (page: Page) => ({
  discrete: (await getRecordedCalls(page, 'discrete')).length,
  continuous: (await getRecordedCalls(page, 'continuous')).length,
});
/** reinit() / update() calls of the fixture element `id` (test/responsive-fixtures.ts records them). */
const getHookCount = async (page: Page, hookName: 'reinit' | 'update', id: string) =>
  (await getRecordedCalls(page, hookName)).filter((call) => call.args[0] === id).length;
const livePresentation = (page: Page, map: Record<string, string>) =>
  page.evaluate((m) => {
    const { fx } = (window as unknown as { fixture: { fx: Fx } }).fixture;
    return fx.resolvePresentation('auto', fx.getEnvironment(), m);
  }, map);

/** Effective values (generated getters) of the given keys on #id. */
const eff = (page: Page, id: string, keys: readonly string[]) =>
  page.evaluate(
    ([i, ks]) => {
      const el = document.getElementById(i as string) as unknown as El;
      return Object.fromEntries((ks as string[]).map((k) => [k, el[k]]));
    },
    [id, keys] as const,
  );

const MAP_KEYS = ['layout', 'columns', 'presentation'] as const;
const LAYER_KEYS = ['accent', 'density', 'label', 'badge'] as const;

// Desktop Chrome project (1280 × 900, mouse) unless a describe block emulates touch.
test.describe('desktop (mouse)', () => {
  // The breakpoint tests move the lines around this width (1300 → mobile, defaults → desktop).
  test.use({ viewport: { width: 1280, height: 900 } });

  test('RS01: snapshot — mouse device is desktop at any width; breakpoint follows the width', async ({ page }) => {
    await open(page, ENV);
    expect(await snapshot(page)).toMatchObject({ device: 'desktop', breakpoint: 'desktop', isTouchPrimary: false });

    await page.setViewportSize({ width: 700, height: 900 });
    await expect.poll(async () => (await snapshot(page)).breakpoint).toBe('mobile');
    expect((await snapshot(page)).device).toBe('desktop'); // capability over width
  });

  test('RS01: discrete channel fires only on a category flip; continuous fires on every size change', async ({ page }) => {
    await open(page, ENV);
    const c0 = await counts(page);

    // Within the desktop bucket: continuous yes, discrete no.
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect.poll(async () => (await counts(page)).continuous).toBeGreaterThan(c0.continuous);
    expect(await expectUnchanged(async () => (await counts(page)).discrete)).toBe(c0.discrete);

    // Cross the 1024 line → discrete fires.
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(async () => (await counts(page)).discrete).toBeGreaterThan(c0.discrete);
    expect((await snapshot(page)).breakpoint).toBe('tablet');
  });

  test('RS01: classifyDevice on simulated snapshots — touch short side decides, mouse is desktop', async ({ page }) => {
    await open(page, ENV);
    const classes = await page.evaluate(() => {
      const { fx } = (window as unknown as { fixture: { fx: Fx } }).fixture;
      return ['phone-portrait', 'phone-landscape', 'ipad-portrait', 'desktop-narrowed', 'desktop', 'tablet-landscape-keyboard'].map((n) =>
        fx.classifyDevice(fx.sim(n)),
      );
    });
    expect(classes).toEqual(['mobile', 'mobile', 'tablet', 'desktop', 'desktop', 'tablet']);
  });

  test('RS01: window.components.breakpoints moves the lines globally; null restores the bucket', async ({ page }) => {
    await open(page, ENV);
    await page.evaluate(() => (window.components!.breakpoints = { mobile: 1300, tablet: 1600, desktop: Infinity }));
    expect((await snapshot(page)).breakpoint).toBe('mobile');
    await page.evaluate(() => (window.components!.breakpoints = null));
    expect((await snapshot(page)).breakpoint).toBe('desktop');
  });

  test('RS01b: window.components.breakpoints set before core loads is adopted', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).components = { breakpoints: { mobile: 1300, tablet: 1600, desktop: Infinity } };
    });
    await open(page, ENV);
    expect((await snapshot(page)).breakpoint).toBe('mobile');
  });

  test('RS02: resolvePresentation — map per class, defaults, forced mode', async ({ page }) => {
    await open(page, ENV);
    const resolve = (mode: string, map: Record<string, string>) =>
      page.evaluate(
        ([m, mp]) => {
          const { fx } = (window as unknown as { fixture: { fx: Fx } }).fixture;
          const envs = ['phone-portrait', 'ipad-portrait', 'desktop'].map((n) => fx.sim(n));
          return [...envs, fx.getEnvironment()].map((e) => fx.resolvePresentation(m as string, e, mp as Record<string, string>));
        },
        [mode, map] as const,
      );
    // [phone, iPad portrait, desktop, live window]
    expect(await resolve('auto', { tablet: 'modal' })).toEqual(['fullscreen', 'modal', 'floating', 'floating']);
    expect(await resolve('auto', {})).toEqual(['fullscreen', 'floating', 'floating', 'floating']);
    expect(await resolve('modal', { tablet: 'floating' })).toEqual(['modal', 'modal', 'modal', 'modal']);
  });

  test('RS03: breakpoint axis flips a narrowed desktop window; base shows through when no entry applies', async ({ page }) => {
    await open(page, RESP);
    expect(await eff(page, 'rs-map', MAP_KEYS)).toEqual({ layout: 'grid', columns: 3, presentation: 'floating' });
    const reinits0 = await getHookCount(page, 'reinit', 'rs-map');

    await page.setViewportSize({ width: 700, height: 900 });
    // desktop device → no device entry; breakpoint.mobile applies.
    await expect.poll(() => eff(page, 'rs-map', MAP_KEYS)).toEqual({ layout: 'stack', columns: 1, presentation: 'floating' });
    const reinits1 = await getHookCount(page, 'reinit', 'rs-map');
    expect(reinits1).toBeGreaterThan(reinits0); // layout is on:'reinit'

    // A base value: the instance map still wins under 768, the base comes back above.
    await page.evaluate(async () => {
      const el = document.getElementById('rs-map') as unknown as El;
      el.setAttribute('columns', '5');
      await el.whenSettled();
    });
    expect(await page.evaluate(() => (window as any).fixture.fx.probe.base?.columns)).toBe(5);
    expect((await eff(page, 'rs-map', ['columns'])).columns).toBe(1);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(() => eff(page, 'rs-map', ['layout', 'columns'])).toEqual({ layout: 'grid', columns: 5 });
  });

  test('RS04: precedence key by key, no reflection, null opt-out, dropped key restores base', async ({ page }) => {
    await open(page, RESP);
    // Apply a layer state, settle, return the effective values + the reflected attributes.
    const apply = (s: Record<string, unknown>) =>
      page.evaluate(async (st) => {
        const c = (window as unknown as { components: Record<string, Record<string, unknown>> & { responsive: unknown; responsiveCallback: unknown } }).components;
        const tag = c['fx-rs-layers'] as Record<string, unknown>;
        const el = document.getElementById('rs-layers') as unknown as El;
        const everywhere = (p: unknown) => ({ device: { mobile: p, tablet: p, desktop: p } });
        c.responsive = st.globalMap ? everywhere({ accent: 'amber', density: 'compact', label: 'page map', badge: 'page map' }) : null;
        c.responsiveCallback = st.globalCb ? () => ({ accent: 'teal', label: 'page callback' }) : null;
        tag.responsive = st.tagMap ? everywhere({ density: 'spacious', label: 'tag map' }) : null;
        tag.responsiveCallback = st.tagCb ? () => ({ label: 'tag callback' }) : null;
        if (st.attr) el.setAttribute('accent', 'rose');
        else el.removeAttribute('accent');
        if (st.instMap) el.setAttribute('responsive', JSON.stringify(everywhere({ label: 'instance map' })));
        else el.removeAttribute('responsive');
        el.responsiveCallback = st.instCb === 'partial' ? () => ({ badge: 'instance callback' }) : st.instCb === 'null' ? () => null : null;
        await el.whenSettled();
        const keys = ['accent', 'density', 'label', 'badge'];
        return {
          eff: Object.fromEntries(keys.map((k) => [k, el[k]])),
          attrs: Object.fromEntries(keys.map((k) => [k, el.getAttribute(k)])),
        };
      }, s);

    let r = await apply({});
    expect(r.eff).toEqual({ accent: 'slate', density: 'comfortable', label: 'base', badge: 'none' });

    r = await apply({ globalMap: true });
    expect(r.eff).toEqual({ accent: 'amber', density: 'compact', label: 'page map', badge: 'page map' });
    expect(r.attrs).toEqual({ accent: null, density: null, label: null, badge: null }); // overrides never reflect

    r = await apply({ globalMap: true, globalCb: true });
    expect(r.eff).toMatchObject({ accent: 'teal', label: 'page callback' });
    r = await apply({ globalMap: true, globalCb: true, tagMap: true });
    expect(r.eff).toMatchObject({ density: 'spacious', label: 'tag map' });
    r = await apply({ globalMap: true, globalCb: true, tagMap: true, tagCb: true });
    expect(r.eff).toMatchObject({ label: 'tag callback' });

    // Explicit attribute beats every page rule.
    const all = { globalMap: true, globalCb: true, tagMap: true, tagCb: true, attr: true };
    r = await apply(all);
    expect(r.eff.accent).toBe('rose');

    r = await apply({ ...all, instMap: true });
    expect(r.eff.label).toBe('instance map');
    r = await apply({ ...all, instMap: true, instCb: 'partial' });
    expect(r.eff).toEqual({ accent: 'rose', density: 'spacious', label: 'instance map', badge: 'instance callback' });

    // Instance null = ignore every page rule; the instance's own values still apply.
    r = await apply({ ...all, instMap: true, instCb: 'null' });
    expect(r.eff).toEqual({ accent: 'rose', density: 'comfortable', label: 'instance map', badge: 'none' });

    // Reset → all layers gone, base restored, globals cleared.
    r = await apply({});
    expect(r.eff).toEqual({ accent: 'slate', density: 'comfortable', label: 'base', badge: 'none' });
    expect(
      await page.evaluate(() => {
        const c = (window as unknown as { components: { responsive: unknown; responsiveCallback: unknown } }).components;
        return [c.responsive ?? null, c.responsiveCallback ?? null];
      }),
    ).toEqual([null, null]);
  });

  test('RS04: page-wide rules do not leak into other elements (their keys differ)', async ({ page }) => {
    await open(page, RESP);
    await page.evaluate(async () => {
      const c = (window as unknown as { components: Record<string, unknown> }).components;
      const p = { accent: 'amber', density: 'compact', label: 'page map', badge: 'page map' };
      c.responsive = { device: { mobile: p, tablet: p, desktop: p } };
      c.responsiveCallback = () => ({ accent: 'teal' });
      for (const id of ['rs-map', 'rs-layers', 'rs-cb']) await (document.getElementById(id) as unknown as El).whenSettled();
    });
    expect(await eff(page, 'rs-layers', LAYER_KEYS)).toEqual({ accent: 'teal', density: 'compact', label: 'page map', badge: 'page map' });
    expect(await eff(page, 'rs-map', MAP_KEYS)).toEqual({ layout: 'grid', columns: 3, presentation: 'floating' });
    expect(await eff(page, 'rs-cb', ['isCompact', 'cols'])).toEqual({ isCompact: false, cols: 4 });
  });

  test('RS05: a callback on a custom width re-runs continuously; update() only on a changed result', async ({ page }) => {
    await open(page, RESP);
    await page.evaluate(async () => {
      const el = document.getElementById('rs-cb') as unknown as El;
      el.responsiveCallback = (window as unknown as { fixture: { fx: Fx } }).fixture.fx.widthCallback; // < 600 compact, < 900 two columns
      await el.whenSettled();
    });
    const cb = () => eff(page, 'rs-cb', ['isCompact', 'cols']);
    const stat = async () => ({
      runs: (await getRecordedCalls(page, 'width-callback')).length,
      updates: await getHookCount(page, 'update', 'rs-cb'),
    });
    expect(await cb()).toEqual({ isCompact: false, cols: 4 });

    await page.setViewportSize({ width: 800, height: 900 }); // between 600 and 900
    await expect.poll(cb).toEqual({ isCompact: false, cols: 2 });

    // Within the same breakpoint bucket ("mobile", ≤ 768): only the continuous channel can see 550.
    await page.setViewportSize({ width: 700, height: 900 });
    await page.setViewportSize({ width: 550, height: 900 });
    await expect.poll(cb).toEqual({ isCompact: true, cols: 1 });

    const before = await stat();
    await page.setViewportSize({ width: 560, height: 900 });
    await page.setViewportSize({ width: 570, height: 900 });
    await expect.poll(async () => (await stat()).runs).toBeGreaterThan(before.runs);
    expect(await expectUnchanged(async () => (await stat()).updates)).toBe(before.updates); // same result → diffed out

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(cb).toEqual({ isCompact: false, cols: 4 }); // dropped keys → base
  });
});

// Touch emulation needs the viewport meta tag (both fixtures have it) — see SPEC §12.7.
test.describe('iPad portrait (touch, 768 × 1024)', () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true });

  test('RS01/RS03: tablet device in the mobile bucket — device entry beats breakpoint entry', async ({ page }) => {
    await open(page, RESP);
    expect(await snapshot(page)).toMatchObject({ isTouchPrimary: true, device: 'tablet', breakpoint: 'mobile' });
    // device.tablet "grid" over breakpoint.mobile "stack"
    expect(await eff(page, 'rs-map', MAP_KEYS)).toEqual({ layout: 'grid', columns: 2, presentation: 'modal' });
    expect(await livePresentation(page, { tablet: 'modal' })).toBe('modal');
  });
});

test.describe('phone (iPhone 13 profile)', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  test.use(iphone);

  test('RS01/RS02/RS03: phone is mobile on both axes', async ({ page }) => {
    await open(page, RESP);
    expect(await snapshot(page)).toMatchObject({ device: 'mobile', breakpoint: 'mobile' });
    expect(await livePresentation(page, { tablet: 'modal' })).toBe('fullscreen');
    expect(await eff(page, 'rs-map', ['layout', 'presentation'])).toEqual({ layout: 'stack', presentation: 'fullscreen' });
    // The fixture must fit the 390px viewport (touch emulation would otherwise zoom out).
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

// The `container` axis: keyed by the component's OWN width (narrow < 480 ≤ medium < 768 ≤ wide), lines from
// --base-container-narrow / -medium read at the element (inherited), re-evaluated live when the box changes.
test.describe('container axis (own width)', () => {
  /** Put a fresh fx-rs-map with `map` into a box of `width`px; returns its id. */
  async function boxed(page: Page, map: unknown, width: number, boxStyle = ''): Promise<void> {
    await page.evaluate(
      ({ map, width, boxStyle }) => {
        document.getElementById('ct-box')?.remove();
        const box = document.createElement('div');
        box.id = 'ct-box';
        box.setAttribute('style', `width: ${width}px; ${boxStyle}`);
        const el = document.createElement('fx-rs-map');
        el.id = 'ct';
        el.setAttribute('responsive', JSON.stringify(map));
        box.append(el);
        document.body.append(box);
      },
      { map, width, boxStyle },
    );
  }
  const cfg = (page: Page) => page.evaluate(() => {
    const el = document.getElementById('ct') as unknown as { layout: string; columns: number; presentation: string };
    return { layout: el.layout, columns: el.columns, presentation: el.presentation };
  });
  const resize = (page: Page, width: number) =>
    page.evaluate((w) => (document.getElementById('ct-box')!.style.width = `${w}px`), width);

  const MAP = { container: { narrow: { layout: 'stack', columns: 1 }, medium: { columns: 2 } } };

  test('the bucket follows the element box, live, on the same window', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, RESP);
    await boxed(page, MAP, 300);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'stack', columns: 1, presentation: 'floating' });
    await resize(page, 600);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'grid', columns: 2, presentation: 'floating' });
    await resize(page, 900);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'grid', columns: 3, presentation: 'floating' }); // wide: base
    await resize(page, 200);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'stack', columns: 1, presentation: 'floating' });
  });

  test('order in one map: breakpoint → container → device (later wins)', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 }); // window bucket mobile, mouse = desktop device
    await open(page, RESP);
    await boxed(
      page,
      {
        breakpoint: { mobile: { columns: 5, layout: 'list', presentation: 'modal' } },
        container: { narrow: { columns: 1, layout: 'stack' } },
        device: { desktop: { columns: 4 } },
      },
      300,
    );
    await expect.poll(() => cfg(page)).toEqual({ layout: 'stack', columns: 4, presentation: 'modal' });
  });

  test("px keys '<N' / '>=N': any line on the element's own width, re-run live when the box crosses one", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, RESP);
    // 360 and 600 sit inside the named buckets (narrow < 480 ≤ medium < 768): only a px line can flip them.
    await boxed(page, { container: { '<360': { layout: 'stack', columns: 1 }, '>=600': { columns: 5 } } }, 300);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'stack', columns: 1, presentation: 'floating' });
    await resize(page, 400); // still narrow — the <360 key stops matching
    await expect.poll(() => cfg(page)).toEqual({ layout: 'grid', columns: 3, presentation: 'floating' });
    await resize(page, 650); // still medium — the >=600 key starts matching
    await expect.poll(() => cfg(page)).toEqual({ layout: 'grid', columns: 5, presentation: 'floating' });
    await resize(page, 350);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'stack', columns: 1, presentation: 'floating' });
  });

  test('the lines are CSS variables read at the element: a section moves them', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, RESP);
    await boxed(page, MAP, 600, '--base-container-narrow: 40rem');   // 640px at a 16px root
    await expect.poll(() => cfg(page)).toEqual({ layout: 'stack', columns: 1, presentation: 'floating' });
    await page.evaluate(() => document.getElementById('ct-box')!.style.removeProperty('--base-container-narrow'));
    await resize(page, 610); // a size change re-reads the lines
    await expect.poll(() => cfg(page)).toEqual({ layout: 'grid', columns: 2, presentation: 'floating' });
  });

  test('a callback gets ctx.container and ctx.width and re-runs as the box changes', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, RESP);
    await boxed(page, {}, 500);
    await page.evaluate(() => {
      (document.getElementById('ct') as unknown as { responsiveCallback: unknown }).responsiveCallback = (ctx: { container: string; width: number }) =>
        ({ columns: ctx.width < 400 ? 1 : 2, layout: ctx.container === 'medium' ? 'list' : 'grid' });
    });
    await expect.poll(() => cfg(page)).toEqual({ layout: 'list', columns: 2, presentation: 'floating' });
    await resize(page, 350);
    await expect.poll(() => cfg(page)).toEqual({ layout: 'grid', columns: 1, presentation: 'floating' });
  });
});

test('OS: navigator.platform beats the UA (WebKit on Windows is not a Mac); window.components.os overrides it', async ({ page }) => {
  await open(page, ENV);
  const read = () =>
    page.evaluate(() => {
      const fx = (window as any).fixture.fx;
      return { os: fx.getEnvironment().os, label: fx.formatShortcut('Mod+K'), platform: navigator.platform };
    });
  const host = await read();
  // Every engine reports the host OS in navigator.platform (Playwright's WebKit keeps a Mac UA everywhere).
  const isMacHost = host.platform.startsWith('Mac');
  expect(host.label).toBe(isMacHost ? '⌘K' : 'Ctrl+K');
  if (host.platform.startsWith('Win')) expect(host.os).toBe('windows');

  await page.evaluate((os) => ((window.components as any).os = os), isMacHost ? 'windows' : 'macos');
  expect((await read()).label).toBe(isMacHost ? 'Ctrl+K' : '⌘K');
  await page.evaluate(() => ((window.components as any).os = 'auto'));
  expect(await read()).toEqual(host);
});

test('OS: window.components.os set before core loads is adopted', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).components = { os: 'macos' };
  });
  await open(page, ENV);
  const label = await page.evaluate(() => (window as any).fixture.fx.formatShortcut('Mod+K'));
  expect(label).toBe('⌘K');
});
