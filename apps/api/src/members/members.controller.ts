import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { MembersService } from './members.service.js';
import { UpdateMemberRolesDto } from './dto/update-member-roles.dto.js';
import { UpdateMemberStatusDto } from './dto/update-member-status.dto.js';

interface AuthenticatedRequest {
  user: {
    userId: string;
    sessionId: string;
    activeTenantId: string | null;
  };
}

@Controller('tenants/:tenantId/members')
@UseGuards(AuthGuard('jwt'))
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  findAll(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
  ) {
    return this.membersService.findAll(
      req.user.userId,
      tenantId,
    );
  }

  @Get(':membershipId')
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
    @Param('membershipId') membershipId: string,
  ) {
    return this.membersService.findOne(
      req.user.userId,
      tenantId,
      membershipId,
    );
  }

  @Patch(':membershipId/roles')
  updateRoles(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
    @Param('membershipId') membershipId: string,
    @Body() dto: UpdateMemberRolesDto,
  ) {
    return this.membersService.updateRoles(
      req.user.userId,
      tenantId,
      membershipId,
      dto,
    );
  }

  @Patch(':membershipId/status')
  updateStatus(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
    @Param('membershipId') membershipId: string,
    @Body() dto: UpdateMemberStatusDto,
  ) {
    return this.membersService.updateStatus(
      req.user.userId,
      tenantId,
      membershipId,
      dto,
    );
  }

  @Delete(':membershipId')
  remove(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
    @Param('membershipId') membershipId: string,
  ) {
    return this.membersService.remove(
      req.user.userId,
      tenantId,
      membershipId,
    );
  }
}
