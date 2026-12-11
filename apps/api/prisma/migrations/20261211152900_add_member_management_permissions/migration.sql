-- Add member management permissions.
INSERT INTO "Permission" ("id", "key", "description", "createdAt")
VALUES
  (gen_random_uuid()::text, 'member:update-status', 'Suspend or reactivate tenant members', NOW()),
  (gen_random_uuid()::text, 'member:remove', 'Remove tenant members', NOW())
ON CONFLICT ("key") DO NOTHING;

-- Grant the permissions to existing OWNER and ADMIN roles.
INSERT INTO "RolePermission" (
  "tenantId",
  "roleId",
  "permissionId",
  "createdAt"
)
SELECT
  r."tenantId",
  r."id",
  p."id",
  NOW()
FROM "Role" r
JOIN "Permission" p
  ON p."key" IN ('member:update-status', 'member:remove')
WHERE r."name" IN ('OWNER', 'ADMIN')
  AND r."isSystem" = true
ON CONFLICT ("tenantId", "roleId", "permissionId") DO NOTHING;
