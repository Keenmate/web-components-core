/**
 * `@keenmate/web-components-core/testing` — runner-agnostic unit-test helpers for
 * BlissElement components (SPEC §12.7). Pure DOM, zero dependencies, works under jsdom and
 * happy-dom. One adoption pattern (docs/usage.md "Unit tests"):
 *
 * ```ts
 * afterEach(() => { cleanup(); resetPageState(); });
 * ```
 */
export {
  afterRemovalCheck,
  cleanup,
  mount,
  nextFrame,
  nextTask,
  nextTick,
  uniqueTag,
  wait,
  type MountAttributeValue,
  type MountOptions,
} from './fixtures.js';
export { onCleanup } from './registry.js';
export { listen, type EventLogEntry, type EventSpy, type ListenOptions } from './event-spy.js';
export { captureConsole, type ConsoleCapture, type ConsoleFilter, type ConsoleLevel, type ConsoleRecord } from './console.js';
export { resetPageState } from './page-state.js';
export {
  setElementSize,
  stubAnimationFrames,
  stubClipboard,
  stubElementInternals,
  stubMatchMedia,
  stubResizeObserver,
  stubViewport,
  type AnimationFramesStub,
  type ClipboardStub,
  type ElementInternalsStub,
  type MatchMediaCalls,
  type MatchMediaOptions,
  type MatchMediaStub,
  type ResizeEntryInit,
  type ResizeObserverStub,
  type SetElementSizeOptions,
  type StubResizeObserver,
  type ViewportSize,
  type ViewportStub,
} from './stubs.js';
export { runConverter, type ConverterRun } from './converter.js';
