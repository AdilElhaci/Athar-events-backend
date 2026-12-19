import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception';
import type { ErrorCode } from '../../../shared/messages';

/** Named values become the client-visible `error` lines (placeholders are not used in messages). */
const detailsOf = (args?: Record<string, unknown>): string[] | undefined =>
  args ? Object.values(args).map((value) => String(value)) : undefined;

export class I18nException extends AppException {
  constructor(
    code: string,
    args: Record<string, unknown> | undefined,
    status: HttpStatus,
  ) {
    super(code as ErrorCode, status, detailsOf(args));
  }

  /** The message key, kept under the old name the services read. */
  get i18nKey(): string {
    return this.code;
  }
}

export class I18nBadRequestException extends I18nException {
  constructor(code: string, args?: Record<string, unknown>) {
    super(code, args, HttpStatus.BAD_REQUEST);
  }
}

export class I18nNotFoundException extends I18nException {
  constructor(code: string, args?: Record<string, unknown>) {
    super(code, args, HttpStatus.NOT_FOUND);
  }
}

export class I18nUnauthorizedException extends I18nException {
  constructor(code: string, args?: Record<string, unknown>) {
    super(code, args, HttpStatus.UNAUTHORIZED);
  }
}

export class I18nConflictException extends I18nException {
  constructor(code: string, args?: Record<string, unknown>) {
    super(code, args, HttpStatus.CONFLICT);
  }
}
