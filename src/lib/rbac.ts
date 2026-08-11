/**
 * Client-side view of the server's access policy.
 *
 * The authority is `app/core/rbac.py`; this file only *reflects* it. Whenever the
 * signed-in user's permission envelope has loaded, every gate here reads from it,
 * so the UI can never offer a module or a button the API will refuse. The static
 * tables below are a fallback for the moment before that request lands (and for
 * offline/error states) — they are intentionally the same matrix.
 *
 * Item-level decisions (approve / reject on a specific agenda) are NOT decided
 * here. They go through `canActOnCurrentStage` in `stageAuth.ts`, because a role
 * alone never authorizes a decision — the stage assignment does.
 */

import type { ApiPermissions, DataScope } from "./services";

export type Capability =
  | "agenda.create"
  | "agenda.edit_any"
  | "agenda.edit_own"
  | "agenda.delete_any"
  | "agenda.delete_own_draft"
  | "agenda.publish"
  | "agenda.submit"
  | "workflow.manage"
  | "merge.manage"
  | "meeting.manage"
  | "org.manage"
  | "history.view_all"
  | "history.view_department"
  | "history.view_scoped"
  | "metrics.view_all"
  | "metrics.view_department"
  | "metrics.view_scoped";

/**
 * Modules every authenticated user may open. Mirrors `_BASE_MODULES`.
 * `reports` (History) is here deliberately — it is RBAC-scoped server-side, so
 * every role sees a real trail of their own work. `settings` stays admin-only.
 */
const BASE_MODULES = ["dashboard", "agenda", "reports"];

/** Extra modules per role, on top of `BASE_MODULES`. Mirrors `_ROLE_MODULES`. */
const ROLE_MODULES: Record<string, string[]> = {
  "Super Admin": ["departments", "members", "templates", "workflows", "meetings", "merge", "settings"],
  Admin: ["departments", "members", "templates", "workflows", "meetings", "merge", "settings"],
  "Department Admin": ["departments", "members", "templates", "workflows", "meetings", "settings"],
  "City Clerk": ["workflows", "meetings", "merge", "templates"],
  "City Council Admin": ["workflows", "meetings"],
  "Planning Commission": ["workflows", "meetings"],
  Creator: ["templates", "workflows"],
  Reviewer: ["workflows"],
  Approver: ["workflows"],
  Viewer: [],
};

/**
 * Capability flags per role. Mirrors `_ROLE_CAPABILITIES`.
 *
 * `merge.manage` / `meeting.manage` are held by every role that has the matching
 * module: the API enforces them on each write there, so a role that can open the
 * screen but lacks the flag would meet a 403 on every button it offers.
 */
const ROLE_CAPABILITIES: Record<string, Capability[]> = {
  "Super Admin": [
    "agenda.create", "agenda.edit_any", "agenda.delete_any", "agenda.publish",
    "agenda.submit", "workflow.manage", "org.manage", "merge.manage", "meeting.manage",
    "history.view_all", "metrics.view_all",
  ],
  Admin: [
    "agenda.create", "agenda.edit_any", "agenda.delete_any", "agenda.publish",
    "agenda.submit", "workflow.manage", "org.manage", "merge.manage", "meeting.manage",
    "history.view_all", "metrics.view_all",
  ],
  "Department Admin": [
    "agenda.create", "agenda.edit_any", "agenda.delete_any", "agenda.publish",
    "agenda.submit", "workflow.manage", "org.manage", "meeting.manage",
    "history.view_department", "metrics.view_department",
  ],
  "City Clerk": [
    "agenda.create", "agenda.submit", "merge.manage", "meeting.manage",
    "history.view_all", "metrics.view_all",
  ],
  "City Council Admin": ["agenda.submit", "history.view_scoped", "metrics.view_scoped"],
  "Planning Commission": ["agenda.submit", "history.view_scoped", "metrics.view_scoped"],
  Creator: [
    "agenda.create", "agenda.edit_own", "agenda.delete_own_draft", "agenda.submit",
    "history.view_scoped", "metrics.view_scoped",
  ],
  Reviewer: ["history.view_scoped", "metrics.view_scoped"],
  Approver: ["history.view_scoped", "metrics.view_scoped"],
  Viewer: ["history.view_scoped", "metrics.view_scoped"],
};

const GLOBAL_VIEW_ROLES = new Set(["Super Admin", "Admin", "City Clerk"]);
const DEPARTMENT_VIEW_ROLES = new Set(["Department Admin"]);

export interface RbacUser {
  role?: string;
  is_superuser?: boolean;
  department_id?: number | string | null;
}

/**
 * Build a permission envelope locally, for the window before `/auth/permissions`
 * responds. Same shape the server returns, so callers never branch on which one
 * they got.
 */
export const fallbackPermissions = (user: RbacUser | null | undefined): ApiPermissions => {
  const role = user?.role || "Viewer";
  const superuser = !!user?.is_superuser;
  const effective = superuser ? "Super Admin" : role;

  let scope: DataScope = "assigned";
  if (superuser || GLOBAL_VIEW_ROLES.has(effective)) scope = "all";
  else if (DEPARTMENT_VIEW_ROLES.has(effective)) scope = "department";
  else if (effective === "Viewer") scope = "published";

  return {
    role,
    is_superuser: superuser,
    department_id: user?.department_id == null ? null : Number(user.department_id),
    data_scope: scope,
    modules: [...new Set([...BASE_MODULES, ...(ROLE_MODULES[effective] || [])])].sort(),
    capabilities: [...(ROLE_CAPABILITIES[effective] || [])].sort(),
  };
};

/** Whether this user may open `module`. */
export const canOpenModule = (perms: ApiPermissions | null, module: string): boolean =>
  !!perms && perms.modules.includes(module);

/** Whether this user holds `capability`. */
export const can = (perms: ApiPermissions | null, capability: Capability): boolean =>
  !!perms && perms.capabilities.includes(capability);

/** Any one of `capabilities`. */
export const canAny = (perms: ApiPermissions | null, ...capabilities: Capability[]): boolean =>
  capabilities.some((c) => can(perms, c));

/**
 * Whether this user administers the organisation — the gate the admin sign-in
 * page applies once someone has authenticated.
 *
 * Defined by capability rather than by a list of role names: `org.manage` is what
 * the server grants to Super Admin, Admin, and Department Admin, so a role added
 * to that group server-side is admitted here without this file changing. It is
 * only a gate on *this screen* — every underlying API call is still checked by
 * the server.
 */
export const isAdministrator = (perms: ApiPermissions | null): boolean =>
  !!perms && (perms.is_superuser || can(perms, "org.manage"));

/**
 * A short, human phrase for how wide the numbers on screen are.
 *
 * Shown next to the dashboard KPIs and the History header so nobody has to wonder
 * whether "12 pending" means twelve for them or twelve for the city — the exact
 * ambiguity that made a Creator's tiles look wrong.
 */
export const scopeLabel = (scope: DataScope | undefined): string => {
  switch (scope) {
    case "all": return "Organisation-wide";
    case "department": return "Your department";
    case "published": return "Published records";
    case "assigned": return "Your items";
    default: return "";
  }
};

export const scopeDescription = (scope: DataScope | undefined): string => {
  switch (scope) {
    case "all": return "Counts cover every department.";
    case "department": return "Counts cover your department only.";
    case "published": return "Counts cover published agendas only.";
    case "assigned":
      return "Counts cover agendas you created, were tagged on, or are assigned to review.";
    default: return "";
  }
};
