import type { MessageTemplate } from '../services/whatsapp-graph.client';

const VARIABLE = /\{\{\s*(\d+)\s*\}\}/g;
/** Buttons that need nothing at send time when their URL has no variable. */
const STATIC_BUTTONS = new Set(['QUICK_REPLY', 'URL', 'PHONE_NUMBER']);

/** Highest {{n}} in the text: how many values a send must fill. */
export const variableCount = (text: string | null | undefined): number =>
  Math.max(0, ...[...(text ?? '').matchAll(VARIABLE)].map((m) => Number(m[1])));

/** Replaces {{n}} with the n-th value (1-based); unknown ones stay as they are. */
export const fillVariables = (text: string, values: string[]): string =>
  text.replace(VARIABLE, (match, n: string) => values[Number(n) - 1] ?? match);

/**
 * Meta's body-variable rules: {{1}}…{{n}} with no gaps, one example per
 * variable, no stray braces, and the text must not start or end with a
 * variable. True when valid.
 */
export function bodyVariablesValid(body: string, examples: string[]): boolean {
  const numbers = [...body.matchAll(VARIABLE)].map((m) => Number(m[1]));
  const distinct = [...new Set(numbers)].sort((a, b) => a - b);
  if (distinct.some((n, i) => n !== i + 1)) return false;
  if (examples.length !== distinct.length) return false;
  if (/\{\{|\}\}/.test(body.replace(VARIABLE, ''))) return false;
  if (distinct.length > 0) {
    const trimmed = body.trim();
    if (/^\{\{\s*\d+\s*\}\}/.test(trimmed)) return false;
    if (/\{\{\s*\d+\s*\}\}[\s.!؟?،,]*$/.test(trimmed)) return false;
  }
  return true;
}

/** Header and footer: one line, no variables. */
export const plainLine = (text?: string) =>
  text === undefined || (!/[\r\n]/.test(text) && !/\{\{|\}\}/.test(text));

/** Meta refuses parameters with new lines, tabs or more than four consecutive spaces. */
export const parameterValid = (value: string) =>
  value.trim().length > 0 && !/[\n\r\t]/.test(value) && !/ {5,}/.test(value);

/** Makes a value acceptable as a template parameter (spreadsheet cells may hold new lines). */
export const cleanParameter = (value: string) =>
  value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {5,}/g, '    ')
    .trim();

const sendableBase = (t: MessageTemplate) =>
  t.status === 'APPROVED' &&
  (t.category === 'UTILITY' || t.category === 'MARKETING') &&
  !!t.body &&
  !t.dynamicUrlButton &&
  t.buttonTypes.every((type) => STATIC_BUTTONS.has(type));

/** A template a campaign can send: body values only, plus an optional image header. */
export const campaignSendable = (t: MessageTemplate): boolean =>
  sendableBase(t) &&
  (!t.headerFormat ||
    t.headerFormat === 'IMAGE' ||
    (t.headerFormat === 'TEXT' && variableCount(t.headerText) === 0));

/** A template the inbox can send as is (no media header). */
export const inboxSendable = (t: MessageTemplate): boolean =>
  sendableBase(t) &&
  (!t.headerFormat ||
    (t.headerFormat === 'TEXT' && variableCount(t.headerText) === 0));
