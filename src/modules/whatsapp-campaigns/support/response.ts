import {
  withMessage,
  type WithMessage,
} from '../../../shared/interceptors/response.interceptor';
import type { ErrorCode } from '../../../shared/messages';
import type { PaginationResult } from './pagination';

/** Same call shape as the Athar helper; the success envelope comes from the shared interceptor. */
export class ResponseHelper {
  static success<T>(data: T, message: string = 'common.ok'): WithMessage<T> {
    return withMessage(data, message as ErrorCode);
  }

  static created<T>(data: T, message: string = 'common.ok'): WithMessage<T> {
    return withMessage(data, message as ErrorCode);
  }

  static updated<T>(data: T, message: string = 'common.ok'): WithMessage<T> {
    return withMessage(data, message as ErrorCode);
  }

  static deleted(message: string): WithMessage<null> {
    return withMessage(null, message as ErrorCode);
  }

  static paginated<T>(
    result: PaginationResult<T>,
    message: string = 'common.ok',
  ): WithMessage<PaginationResult<T>> {
    return withMessage(result, message as ErrorCode);
  }
}
