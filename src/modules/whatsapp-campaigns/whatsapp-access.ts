import { applyDecorators, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RequireUserType, UserTypeGuard } from '../auth/guards/user-type.guard';
import { UserType } from '../users/entities/user.entity';

/** Platform admins only: the campaign number is one account for the whole platform. */
export const AdminWaCampaignAccess = () =>
  applyDecorators(
    ApiBearerAuth('access-token'),
    UseGuards(JwtAuthGuard, UserTypeGuard),
    RequireUserType(UserType.PLATFORM_ADMIN),
    ApiUnauthorizedResponse({
      description: 'Missing or invalid access token.',
    }),
    ApiForbiddenResponse({ description: 'Platform admins only.' }),
  );
