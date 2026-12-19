import { createParamDecorator } from '@nestjs/common';

/**
 * The campaign account is platform-wide, so the scope is always null (the
 * services keep the parameter for the sender lookup).
 */
export const WaCampaignScopeParam = createParamDecorator((): null => null);
