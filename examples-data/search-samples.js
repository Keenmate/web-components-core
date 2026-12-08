// Shared by the search page's demos (examples-search.html).

/** 'Zlín' stored decomposed: i + a combining acute (5 code units; composed it is 4). */
export const NFD_ZLIN = 'Zli\u0301n';

/** An ActiveSearchTerm (prepareSearchTerm's result) in one line. */
export function describeSearchTerm(term) {
    if (term.kind === 'none') return 'none';
    return term.kind === 'text' ? `text "${term.text}"` : `regex ${term.re}`;
}
