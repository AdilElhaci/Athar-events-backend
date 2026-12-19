import { ApiOkResponse } from '@nestjs/swagger';

/** Swagger 200 response; `type` and `description` are optional. */
export const ApiSuccessResponse = (
  options: {
    type?: unknown;
    description?: string;
  } = {},
) =>
  ApiOkResponse({
    type: options.type as never,
    description: options.description ?? 'Success.',
  });
