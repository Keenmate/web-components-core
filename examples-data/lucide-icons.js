// DOM helpers page (DH05, DH12): a Lucide icon set behind a renderIconCallback.
// Names 'lucide-*' → a span masked with the lucide-static SVG, painted in currentColor;
// null for every other name (not mine — the next rule decides).

/** Bundled with the page (a base64 data: URL, no request); the other names load from the CDN. */
const BUNDLED_SVGS = {
    'lucide-heart': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
};
const LUCIDE_NAME_PATTERN = /^lucide-[a-z0-9-]+$/;
const CDN_URL = 'https://unpkg.com/lucide-static@1.87.0/icons/';

const renderMask = (url) => `<span aria-hidden="true" style="display:inline-block;width:1em;height:1em;`
    + `background:currentColor;-webkit-mask:url('${url}') center/contain no-repeat;mask:url('${url}') center/contain no-repeat"></span>`;

/** The icon markup for a 'lucide-*' name, or null. */
export function renderLucideIcon(name) {
    if (!LUCIDE_NAME_PATTERN.test(name)) return null;
    const svg = BUNDLED_SVGS[name];
    return renderMask(svg ? `data:image/svg+xml;base64,${btoa(svg)}` : `${CDN_URL}${name.slice('lucide-'.length)}.svg`);
}
