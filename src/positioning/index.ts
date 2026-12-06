/**
 * `@keenmate/web-components-core/positioning` — floating-element positioning
 * over a single pinned `@floating-ui/dom` (SPEC §12.2). One low-level
 * {@link anchor} primitive plus the {@link createTooltip} / {@link createPopover}
 * presets that cover the tooltip and dropdown/popover shapes the five components
 * re-wrapped ~15 ways. A separate subpath so `@floating-ui/dom` stays opt-in and
 * out of the base import graph. Overlays that don't float (modal / panel / sheet
 * sessions, presentation, scroll lock, back entry, overlay coordination) are in the
 * main index, section 7 "Overlays".
 */
export { anchor } from './anchor.js';
export { createTooltip, TOOLTIP_CLASS, TOOLTIP_CSS } from './tooltip.js';
export { createPopover } from './popover.js';
// One transient message per component — an inline strip or a floating toast (SPEC §12.36).
export { createMessage, MESSAGE_VARIANTS } from './message.js';
export type { CreateMessageOptions, MessageHandle, MessageShowOptions, MessageVariant } from './message.js';
export { findOverlayContainer } from './overlay-container.js';
// The 12 placement values, for a component's `*-placement` input (`toEnum(PLACEMENTS, …)`).
export { PLACEMENTS } from './types.js';
// A styled layer outside the component (drag ghost, drop pads, cover overlay) — B13.
export { createLayer } from './layer.js';
export type { Layer, LayerOptions, LayerRect } from './layer.js';
export {
  getFixedPositionOffsetParent,
  findContainingBlockCulprit,
  describeContainingBlockProps,
  detectFixedDrift,
} from './containing-block.js';
export type { DriftReport } from './containing-block.js';
// Re-export floating-ui's base `platform` object so a component building a custom
// platform for the `anchor({ platform })` escape hatch can do so WITHOUT taking a
// second, independently-versioned `@floating-ui/dom` dependency. Core owns the one
// pinned version; consumers spread this (`{ ...platform, getOffsetParent }`).
export { platform } from '@floating-ui/dom';
export type {
  AnchorHandle,
  AnchorOffset,
  AnchorOptions,
  MatchWidth,
  PlacementLock,
  Placement,
  Platform,
  Strategy,
  VirtualElement,
} from './types.js';
export type { TooltipDelay, TooltipHandle, TooltipOptions } from './tooltip.js';
export type { PopoverCloseReason, PopoverCloseRule, PopoverHandle, PopoverOptions } from './popover.js';
