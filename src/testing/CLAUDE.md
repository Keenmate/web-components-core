## Testing utilities (`src/testing/`, SPEC §12.7 — implemented)

`@keenmate/web-components-core/testing` = the unit-test helpers every component suite uses instead of
its own copies (pure DOM, **zero deps, no `vi.*`**). One adoption: `afterEach(() => { cleanup(); resetPageState(); })`
(canonical snippet: docs/usage.md "Unit tests"). Files: `fixtures.ts` (`mount` async with attrs/props/parent,
`cleanup`, `uniqueTag`, waits), `registry.ts` (`onCleanup` + the
internal restore list every stub/capture/spy registers into), `event-spy.ts` (`listen` with `shouldRecordOnHandlers`),
`console.ts` (`captureConsole` — captures at the logging engine via `setLogSink` in
`logging/log-core.ts`), `stubs.ts` (matchMedia / viewport / ResizeObserver + `setElementSize` / rAF /
clipboard / ElementInternals — each with the counts / hand delivery / `isAvailable: false` a core suite needed, so
no suite keeps its own stub; `stubElementInternals` only RECORDS, no `form` — C-TE-14), `converter.ts` (`runConverter`), `page-state.ts` (`resetPageState` +
the `PAGE_STATE` coverage table).

**Adding page-wide state anywhere in core** (a `sharedState` key, a `window.components` setting, a
per-tag setting, a module-level `__reset*` hook, a localStorage writer): add its reset to `PAGE_STATE`
(or the key to `NOT_PAGE_STATE` with the reason) — `page-state.test.ts` scans the sources and fails otherwise.

The suite runs under jsdom AND happy-dom (`test.projects` in `vitest.config.ts`; happy-dom ^21, the devkit range). happy-dom
quirk: `customElements.upgrade()` is a no-op (a detached element upgrades on connect).

`BlissElement.whenSettled()` / `flush()` are documented in the root `CLAUDE.md`.

Playwright + device classes (SPEC §12.7 note): `isMobile: true` on a page WITHOUT
`<meta name="viewport">` reports `innerWidth` 980 → `classifyDevice` = `tablet`. For
`mobile`, emulate touch (`hasTouch: true`) or a device profile on a page WITH the
meta tag. A narrow viewport without touch is still `desktop` (width rules need a
`responsiveCallback`).
