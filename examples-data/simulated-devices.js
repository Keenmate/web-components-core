// Simulated environment snapshots for the responsive page (RS01, RS02): pure inputs to
// classifyDevice() / resolvePresentation(), so the rules can be read for devices the reader
// doesn't have at hand.
import { getEnvironment } from '@keenmate/web-components-core';

const TOUCH = { pointer: 'coarse', hasCoarsePointer: true, canHover: false, isTouchPrimary: true };
const MOUSE = { pointer: 'fine', hasCoarsePointer: false, canHover: true, isTouchPrimary: false };

/** name, viewport width × height, pointer capability. */
export const SIMULATED_DEVICES = [
    { name: 'Phone (portrait)', width: 390, height: 844, capability: TOUCH },
    { name: 'Phone (landscape)', width: 844, height: 390, capability: TOUCH },
    { name: 'iPad portrait', width: 768, height: 1024, capability: TOUCH },
    { name: 'iPad landscape', width: 1024, height: 768, capability: TOUCH },
    { name: 'Desktop narrowed', width: 700, height: 900, capability: MOUSE },
    { name: 'Desktop', width: 1440, height: 900, capability: MOUSE },
];

/**
 * The snapshot a simulated device would report. Its breakpoint comes from `lines`
 * ({ mobile, tablet }: inclusive max widths) — core doesn't expose its lines.
 */
export function getSimulatedEnvironment(device, lines = { mobile: 768, tablet: 1024 }) {
    const { width, height, capability } = device;
    return {
        ...getEnvironment(),
        ...capability,
        viewportWidth: width,
        viewportHeight: height,
        screenShortSide: Math.min(width, height), // a simulated device: its screen is its viewport
        orientation: height >= width ? 'portrait' : 'landscape',
        breakpoint: width <= lines.mobile ? 'mobile' : width <= lines.tablet ? 'tablet' : 'desktop',
    };
}
