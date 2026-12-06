/** Locale + UI strings (SPEC §12.24): `window.components.locale` / `.security`, settings, numbers, collation, labels. */
export { getPageLocale, getPageSecurity, observePageLocale } from './page-locale.js';
export type { LabelTranslateContext, LocaleSettings, PageLocale, PageSecurity, TranslateCallback } from './page-locale.js';
export {
  getDateFormat,
  resolveLocaleSettings,
  getMonthNames,
  getNumberSeparators,
  getTimeFormat,
  getWeekdayNames,
  getWeekStartDay,
  resolveLocale,
} from './settings.js';
export type { ResolvedLocaleSettings } from './settings.js';
export { formatNumber, parseNumber } from './numbers.js';
export { getCollator } from './collation.js';
export type { NumberFormatOptions, ParseNumberCallback, ParseNumberContext, ParseNumberOptions } from './numbers.js';
export { createLabels, createLabelsView, formatLabel, getLabelFallbackKeys, isLabels, resolveLabel } from './labels.js';
export type { CreateLabelsOptions, LabelOptions, LabelParams, Labels, LabelsView, OwnLabels } from './labels.js';
