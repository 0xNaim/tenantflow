import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  PermissionKey,
} from '../authorization/permissions.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TenantTransactionService } from '../tenancy/tenant-transaction.service.js';
import { UpdateMemberRolesDto } from './dto/update-member-roles.dto.js';
import { UpdateMemberStatusDto } from './dto/update-member-status.dto.js';

type Actor = {
  id: string;
  roleNames: string[];
  permissionKeys: string[];
};

@Injectable()
export class MembersService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly tenantTransactionService: TenantTransactionService,
  ) {}

  private async getActor(
    tx: Prisma.TransactionClient,
    userId: string,
    tenantId: string,
  ): Promise<Actor> {
    const membership = await tx.membership.findFirst({
      where: {
        userId,
        tenantId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        roles: {
          select: {
            role: {
              select: {
                name: true,
                permissions: {
                  select: {
                    permission: {
                      select: {
                        key: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('Active tenant membership required');
    }

    const roleNames = membership.roles.map((item) => item.role.name);

    const permissionKeys = membership.roles.flatMap((item) =>
      item.role.permissions.map((permission) => permission.permission.key),
    );

    return {
      id: membership.id,
      roleNames,
      permissionKeys: [...new Set(permissionKeys)],
    };
  }

  private assertPermission(actor: Actor, permission: PermissionKey) {
    if (!actor.permissionKeys.includes(permission)) {
      throw new ForbiddenException('Insufficient tenant permissions');
    }
  }

  private async getTargetMembership(
    tx: Prisma.TransactionClient,
    tenantId: string,
    membershipId: string,
  ) {
    const target = await tx.membership.findFirst({
      where: {
        id: membershipId,
        tenantId,
      },
      select: {
        id: true,
        userId: true,
        status: true,
        user: {
          select: {
            email: true,
          },
        },
        roles: {
          select: {
            role: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });

    if (!target) {
      throw new NotFoundException('Membership not found');
    }

    return target;
  }

  private async assertAnotherActiveOwnerExists(
    tx: Prisma.TransactionClient,
    tenantId: string,
    excludedMembershipId: string,
  ) {
    const otherOwnerCount = await tx.membership.count({
      where: {
        tenantId,
        status: 'ACTIVE',
        id: {
          not: excludedMembershipId,
        },
        roles: {
          some: {
            role: {
              name: 'OWNER',
              isSystem: true,
            },
          },
        },
      },
    });

    if (otherOwnerCount === 0) {
      throw new BadRequestException(
        'The tenant must have at least one active owner',
      );
    }
  }

  async findAll(userId: string, tenantId: string) {
    return this.tenantTransactionService.withTenantContext(
      userId,
      tenantId,
      async (tx) => {
        const actor = await this.getActor(tx, userId, tenantId);
        this.assertPermission(actor, PERMISSIONS.MEMBER_READ);

        const memberships = await tx.membership.findMany({
          where: { tenantId },
          select: {
            id: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            user: {
              select: {
                id: true,
                email: true,
              },
            },
            roles: {
              select: {
                role: {
                  select: {
                    id: true,
                    name: true,
                    isSystem: true,
                  },
                },
              },
            },
          },
          orderBy: {
            createdAt: 'asc',
          },
        });

        return memberships.map((membership) => ({
          id: membership.id,
          user: membership.user,
          status: membership.status,
          roles: membership.roles.map((item) => item.role),
          joinedAt: membership.createdAt,
          updatedAt: membership.updatedAt,
        }));
      },
    );
  }

  async findOne(userId: string, tenantId: string, membershipId: string) {
    return this.tenantTransactionService.withTenantContext(
      userId,
      tenantId,
      async (tx) => {
        const actor = await this.getActor(tx, userId, tenantId);
        this.assertPermission(actor, PERMISSIONS.MEMBER_READ);

        const target = await this.getTargetMembership(
          tx,
          tenantId,
          membershipId,
        );

        return {
          id: target.id,
          user: target.user,
          status: target.status,
          roles: target.roles.map((item) => item.role),
        };
      },
    );
  }

  async updateRoles(
    userId: string,
    tenantId: string,
    membershipId: string,
    dto: UpdateMemberRolesDto,
  ) {
    return this.tenantTransactionService.withTenantContext(
      userId,
      tenantId,
      async (tx) => {
        const actor = await this.getActor(tx, userId, tenantId);
        this.assertPermission(actor, PERMISSIONS.MEMBER_UPDATE_ROLE);

        const target = await this.getTargetMembership(
          tx,
          tenantId,
          membershipId,
        );

        if (target.status === 'REMOVED') {
          throw new BadRequestException(
            'Cannot update roles of a removed member',
          );
        }

        const isActorOwner = actor.roleNames.includes('OWNER');
        const targetIsOwner = target.roles.some(
          (item) => item.role.name === 'OWNER',
        );

        if (targetIsOwner && !isActorOwner) {
          throw new ForbiddenException(
            'Only an owner can modify another owner',
          );
        }

        const roles = await tx.role.findMany({
          where: {
            tenantId,
            id: {
              in: dto.roleIds,
            },
          },
          select: {
            id: true,
            name: true,
          },
        });

        if (roles.length !== dto.roleIds.length) {
          throw new BadRequestException(
            'One or more roles do not belong to this tenant',
          );
        }

        const assignsOwner = roles.some((role) => role.name === 'OWNER');

        if (assignsOwner && !isActorOwner) {
          throw new ForbiddenException(
            'Only an owner can assign the OWNER role',
          );
        }

        const keepsOwner = roles.some((role) => role.name === 'OWNER');

        if (targetIsOwner && !keepsOwner) {
          await this.assertAnotherActiveOwnerExists(tx, tenantId, membershipId);
        }

        await tx.membershipRole.deleteMany({
          where: {
            tenantId,
            membershipId,
          },
        });

        await tx.membershipRole.createMany({
          data: roles.map((role) => ({
            tenantId,
            membershipId,
            roleId: role.id,
          })),
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorUserId: userId,
            action: 'member.roles_updated',
            status: 'SUCCESS',
            resourceType: 'MEMBERSHIP',
            resourceId: membershipId,
            metadata: {
              assignedRoles: roles.map((role) => role.name),
            },
          },
        });

        return {
          membershipId,
          roles,
        };
      },
    );
  }

  async updateStatus(
    userId: string,
    tenantId: string,
    membershipId: string,
    dto: UpdateMemberStatusDto,
  ) {
    return this.tenantTransactionService.withTenantContext(
      userId,
      tenantId,
      async (tx) => {
        const actor = await this.getActor(tx, userId, tenantId);
        this.assertPermission(actor, PERMISSIONS.MEMBER_UPDATE_STATUS);

        const target = await this.getTargetMembership(
          tx,
          tenantId,
          membershipId,
        );

        if (target.status === 'REMOVED') {
          throw new BadRequestException(
            'A removed member cannot be reactivated',
          );
        }

        if (target.userId === userId && dto.status === 'SUSPENDED') {
          throw new BadRequestException(
            'You cannot suspend your own membership',
          );
        }

        const targetIsOwner = target.roles.some(
          (item) => item.role.name === 'OWNER',
        );
        const isActorOwner = actor.roleNames.includes('OWNER');

        if (targetIsOwner && !isActorOwner) {
          throw new ForbiddenException(
            'Only an owner can change another owner status',
          );
        }

        if (targetIsOwner && dto.status === 'SUSPENDED') {
          await this.assertAnotherActiveOwnerExists(tx, tenantId, membershipId);
        }

        const updated = await tx.membership.update({
          where: {
            tenantId_userId: {
              tenantId,
              userId: target.userId,
            },
          },
          data: {
            status: dto.status,
          },
          select: {
            id: true,
            status: true,
            updatedAt: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorUserId: userId,
            action: 'member.status_updated',
            status: 'SUCCESS',
            resourceType: 'MEMBERSHIP',
            resourceId: membershipId,
            metadata: {
              previousStatus: target.status,
              newStatus: dto.status,
            },
          },
        });

        return updated;
      },
    );
  }

  async remove(userId: string, tenantId: string, membershipId: string) {
    return this.tenantTransactionService.withTenantContext(
      userId,
      tenantId,
      async (tx) => {
        const actor = await this.getActor(tx, userId, tenantId);
        this.assertPermission(actor, PERMISSIONS.MEMBER_REMOVE);

        const target = await this.getTargetMembership(
          tx,
          tenantId,
          membershipId,
        );

        if (target.status === 'REMOVED') {
          throw new BadRequestException('Member is already removed');
        }

        if (target.userId === userId) {
          throw new BadRequestException(
            'You cannot remove your own membership',
          );
        }

        const targetIsOwner = target.roles.some(
          (item) => item.role.name === 'OWNER',
        );
        const isActorOwner = actor.roleNames.includes('OWNER');

        if (targetIsOwner && !isActorOwner) {
          throw new ForbiddenException(
            'Only an owner can remove another owner',
          );
        }

        if (targetIsOwner && target.status === 'ACTIVE') {
          await this.assertAnotherActiveOwnerExists(tx, tenantId, membershipId);
        }

        const updated = await tx.membership.update({
          where: {
            tenantId_userId: {
              tenantId,
              userId: target.userId,
            },
          },
          data: {
            status: 'REMOVED',
          },
          select: {
            id: true,
            status: true,
            updatedAt: true,
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId,
            actorUserId: userId,
            action: 'member.removed',
            status: 'SUCCESS',
            resourceType: 'MEMBERSHIP',
            resourceId: membershipId,
            metadata: {
              removedUserId: target.userId,
              removedEmail: target.user.email,
            },
          },
        });

        return updated;
      },
    );
  }
}
