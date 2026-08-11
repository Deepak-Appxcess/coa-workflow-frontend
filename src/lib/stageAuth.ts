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
 * Whether the stage names this user — by role, by department, or by name.
 *
 * Exported because callers need it per stage, not just for the current one: the
 * agenda board asks "which stage was mine?" in order to tell whether an item has
 * moved past it.
 */
export const stageNamesUser = (stage: WorkflowStage, user: StageAuthUser | null | undefined): boolean => {
  // Role-based.
  if (stage.assignedRoles.includes(user?.role || '')) return true;

  // Department / member-based (empty memberIds = the whole department qualifies).
  for (const d of stage.assignedDepartments || []) {
    const memberIds = d.memberIds || [];
    if (memberIds.length) {
      if (memberIds.includes(String(user?.id))) return true;
    } else if (d.departmentId && String(user?.department_id) === String(d.departmentId)) {
      return true;
    }
  }

  // Explicitly resolved members on the stage.
  return (stage.assignedUserIds || []).includes(String(user?.id));
};

/** Nobody was assigned to the stage, so the backend lets anyone act on it. */
const stageIsUnrestricted = (stage: WorkflowStage): boolean =>
  !stage.assignedRoles.length &&
  !(stage.assignedDepartments || []).length &&
  !(stage.assignedUserIds || []).length;

/**
 * Whether reviewing is part of this user's job — named on any stage of any
 * workflow.
 *
 * `canActOnCurrentStage` answers "may they decide *this* item"; this answers "do
 * they review at all", which is what a dashboard needs in order to lay out its
 * sections. Asking the per-item question of a list instead would make the review
 * queue appear and vanish as items moved through it, and would hide it from a
 * reviewer whose queue happens to be empty right now.
 *
 * Unrestricted stages deliberately do NOT count here, though they do in
 * `canActOnCurrentStage`. A stage with nobody assigned is a gap in the workflow's
 * configuration, not a declaration that all ten roles are reviewers — counting it
 * would hand every Viewer a review queue. Nothing is hidden by the distinction:
 * an item on such a stage still reaches whoever can act on it through the personal
 * work queue, which asks the per-item question.
 */
export const isStageParticipant = (
  workflows: Workflow[],
  user: StageAuthUser | null | undefined
): boolean => {
  if (user?.is_superuser || user?.role === 'Super Admin') return true;
  return workflows.some(w => w.stages.some(s => stageNamesUser(s, user)));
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

  return stageNamesUser(stage, user) || stageIsUnrestricted(stage);
};
