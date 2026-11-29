/**
 * Roles. Platform roles (owner, admin) span every tenant. Tenant roles apply inside one client tenant.
 */
export type PlatformRole = "owner" | "admin";
export type TenantRole = "client_admin" | "developer" | "agent_manager" | "analyst" | "member" | "api_consumer";

export const TENANT_ROLES: TenantRole[] = ["client_admin", "developer", "agent_manager", "analyst", "member", "api_consumer"];

export const ROLE_LABELS: Record<PlatformRole | TenantRole, string> = {
  owner: "Platform Owner",
  admin: "Administrator",
  client_admin: "Client Administrator",
  developer: "Developer",
  agent_manager: "Agent Manager",
  analyst: "Analyst",
  member: "Standard User",
  api_consumer: "API Consumer",
};

export type Permission =
  | "platform.manage" // tenants, platform settings, security
  | "models.manage" // install/remove models and engine
  | "training.manage"
  | "members.manage"
  | "chat.use"
  | "agents.read"
  | "agents.write"
  | "agents.publish"
  | "knowledge.read"
  | "knowledge.write"
  | "memory.read"
  | "memory.write"
  | "keys.manage"
  | "usage.read"
  | "audit.read";

const TENANT_GRANTS: Record<TenantRole, Permission[]> = {
  client_admin: ["training.manage", "members.manage", "chat.use", "agents.read", "agents.write", "agents.publish", "knowledge.read", "knowledge.write", "memory.read", "memory.write", "keys.manage", "usage.read", "audit.read"],
  developer: ["chat.use", "agents.read", "agents.write", "knowledge.read", "knowledge.write", "memory.read", "keys.manage", "usage.read"],
  agent_manager: ["chat.use", "agents.read", "agents.write", "agents.publish", "knowledge.read", "knowledge.write", "memory.read", "memory.write", "usage.read"],
  analyst: ["chat.use", "agents.read", "knowledge.read", "memory.read", "usage.read", "audit.read"],
  member: ["chat.use", "agents.read", "knowledge.read", "memory.read"],
  api_consumer: [],
};

export function can(platformRole: PlatformRole | null, tenantRole: TenantRole | null, p: Permission): boolean {
  if (platformRole === "owner") return true;
  if (platformRole === "admin") return p !== "platform.manage";
  if (p === "platform.manage" || p === "models.manage") return false;
  return !!tenantRole && TENANT_GRANTS[tenantRole].includes(p);
}
