import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

/** Canonical stored format: +966 followed by a 9-digit mobile number starting with 5. */
export const SAUDI_MOBILE_REGEX = /^\+9665\d{8}$/;

const SAUDI_MOBILE_INPUT_REGEX = /^(?:\+966|00966|966|0)?(5\d{8})$/;

function toAsciiDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes a Saudi mobile number to +9665XXXXXXXX.
 * Accepts 5XXXXXXXX, 05XXXXXXXX, 9665XXXXXXXX, 009665XXXXXXXX and +9665XXXXXXXX,
 * with Arabic-Indic digits, spaces, dashes or parentheses.
 * Returns null when the value is not a Saudi mobile number.
 */
export function normalizeSaudiMobile(value: string): string | null {
  const compact = toAsciiDigits(value).replace(/[\s\-()]/g, '');
  const match = SAUDI_MOBILE_INPUT_REGEX.exec(compact);

  return match ? `+966${match[1]}` : null;
}

/**
 * Builds the digits to match against stored phone numbers from a free-text
 * search term, so "0501234567" and "+966 50 123" both find +966501234567.
 * Returns null when the term does not look like a phone number.
 */
export function toSaudiPhoneSearchTerm(search: string): string | null {
  const compact = toAsciiDigits(search).replace(/[\s\-()+]/g, '');
  if (!/^\d{3,}$/.test(compact)) {
    return null;
  }

  return compact.replace(/^00/, '').replace(/^0/, '');
}

/**
 * Validates a Saudi mobile number and rewrites it to +9665XXXXXXXX.
 * Invalid values are left untouched so validation reports them.
 */
export function IsSaudiMobile() {
  return applyDecorators(
    Transform(({ value }) => {
      const rawValue: unknown = value;
      if (typeof rawValue !== 'string') {
        return rawValue;
      }

      return normalizeSaudiMobile(rawValue) ?? rawValue;
    }),
    Matches(SAUDI_MOBILE_REGEX, { message: 'validation.saudi_mobile' }),
  );
}
