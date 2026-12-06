import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CreateTenantDto } from './dto/create-tenant.dto.js';
import { UpdateTenantDto } from './dto/update-tenant.dto.js';
import { TenantsService } from './tenants.service.js';

interface AuthenticatedRequest {
  user: {
    userId: string;
    sessionId: string;
    activeTenantId: string | null;
  };
}

@Controller('tenants')
@UseGuards(AuthGuard('jwt'))
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateTenantDto) {
    return this.tenantsService.create(req.user.userId, req.user.sessionId, dto);
  }

  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    return this.tenantsService.findAll(req.user.userId);
  }

  @Get('active')
  getActiveTenant(@Req() req: AuthenticatedRequest) {
    return this.tenantsService.getActiveTenant(
      req.user.userId,
      req.user.sessionId,
    );
  }

  @Get(':tenantId')
  findOne(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
  ) {
    return this.tenantsService.findOne(req.user.userId, tenantId);
  }

  @Patch(':tenantId')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
    @Body() dto: UpdateTenantDto,
  ) {
    return this.tenantsService.update(req.user.userId, tenantId, dto);
  }

  @Post(':tenantId/switch')
  switchActiveTenant(
    @Req() req: AuthenticatedRequest,
    @Param('tenantId') tenantId: string,
  ) {
    return this.tenantsService.switchActiveTenant(
      req.user.userId,
      req.user.sessionId,
      tenantId,
    );
  }
}
