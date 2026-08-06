import type { AgendaItem, Workflow, WorkflowStage } from '../data/mockData';

/** The subset of the signed-in user the stage check needs. */
export interface StageAuthUser {
  id?: string | number;
  role?: string;
  is_superuser?: boolean;
  department_id?: number | string | null;
}

/** The workflow stage an agenda item currently sits on, if it can be resolved. */
export const findCurrentStage = (
  item: Pick<AgendaItem, 'workflowId' | 'currentStage'>,
  workflows: Workflow[]
): WorkflowStage | undefined => {
  if (!item.workflowId || !item.currentStage) return undefined;
  const wf = workflows.find(w => String(w.id) === String(item.workflowId));
  return wf?.stages.find(s => s.name === item.currentStage);
};

/**
 * Whether this user may approve/reject the item at its current stage.
 *
 * Mirrors `_user_authorized_for_stage` in the backend's agenda_service EXACTLY:
 * authorization is PER STAGE, so a role like Admin / Department Admin / City Clerk
 * is NOT a global override — it only qualifies where that role (or the user's
 * department/membership) is assigned to that stage. Only the Super Admin bypasses
 * it. Any looser rule here puts Approve/Reject buttons on screen that end in a 403.
 */
export const canActOnCurrentStage = (
  item: AgendaItem,
  workflows: Workflow[],
  user: StageAuthUser | null | undefined
): boolean => {
  if (user?.is_superuser || user?.role === 'Super Admin') return true;

  // Explicitly tagged as a reviewer with a decision still pending.
  const isPendingTaggedReviewer = item.reviews?.some(
    r => String(r.user?.id) === String(user?.id) && r.decision === 'Pending'
  );
  if (isPendingTaggedReviewer) return true;

  // No workflow stage at all -> the backend treats the item as unrestricted.
  if (!item.workflowId || !item.currentStage) return true;

  const stage = findCurrentStage(item, workflows);
  // Stage exists but isn't visible/resolvable for this user -> not authorized.
  if (!stage) return false;

  const depts = stage.assignedDepartments || [];
  const explicitUsers = stage.assignedUserIds || [];

  // Role-based.
  if (stage.assignedRoles.includes(user?.role || '')) return true;

  // Department / member-based (empty memberIds = the whole department qualifies).
  for (const d of depts) {
    const memberIds = d.memberIds || [];
    if (memberIds.length) {
      if (memberIds.includes(String(user?.id))) return true;
    } else if (d.departmentId && String(user?.department_id) === String(d.departmentId)) {
      return true;
    }
  }

  // Explicitly resolved members on the stage.
  if (explicitUsers.includes(String(user?.id))) return true;

  // Unrestricted stage (nothing assigned) stays permissive, matching the backend.
  if (!stage.assignedRoles.length && !depts.length && !explicitUsers.length) return true;

  return false;
};
