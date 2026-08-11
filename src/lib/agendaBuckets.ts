import type { AgendaItem, Workflow } from "../data/mockData";
import type { ApiPermissions } from "./services";
import { canActOnCurrentStage, stageNamesUser, type StageAuthUser } from "./stageAuth";

/**
 * Which status bucket an agenda belongs in, *for the person looking at it*.
 *
 * The five statuses are the organisation's view of an item: "Under Review" means
 * some stage, somewhere, has still to sign off. Whoever runs the process needs
 * exactly that. Whoever works inside it needs a different question answered — "is
 * this still on me?" — and the raw status answers it wrongly: a Creator whose
 * agenda cleared its first review reads "Under Review" as though nothing had
 * happened, when their part is done and it is two stages further on.
 *
 * Lives here rather than in a component because two screens ask it — the agenda
 * board's columns and the workflow tracker's counters — and an item that sits in
 * "Approved" on one of them must not sit in "Under Review" on the other.
 */

export interface BucketContext {
  workflows: Workflow[];
  user: StageAuthUser | null | undefined;
  permissions: ApiPermissions | null;
}

/**
 * Whether this reader oversees the process rather than working items in it.
 *
 * Admin, Department Admin and City Clerk keep the literal statuses: they run the
 * pipeline, and a per-person reinterpretation would distort the totals they rely
 * on. Everyone else gets their own part's state.
 */
export const seesLiteralStatuses = (permissions: ApiPermissions | null): boolean =>
  permissions?.data_scope === "all" || permissions?.data_scope === "department";

const workflowOf = (item: AgendaItem, workflows: Workflow[]): Workflow | undefined =>
  workflows.find(w => String(w.id) === String(item.workflowId));

/** Where the item sits in its workflow, as an index into the stage list. */
const stageIndexOf = (item: AgendaItem, wf: Workflow): number =>
  wf.stages.findIndex(s =>
    item.currentStageId ? String(s.id) === String(item.currentStageId) : s.name === item.currentStage
  );

/** The last stage this user is named on, or -1 when they own none of them. */
const myStageIndex = (wf: Workflow, user: StageAuthUser | null | undefined): number =>
  wf.stages.reduce((last, s, i) => (stageNamesUser(s, user) ? i : last), -1);

export const agendaBucketOf = (item: AgendaItem, ctx: BucketContext): string => {
  const { workflows, user, permissions } = ctx;
  // Draft, Approved, Rejected and Published already mean the same thing to
  // everybody; only "Under Review" hides whose turn it is.
  if (item.status !== "Under Review" || seesLiteralStatuses(permissions)) return item.status;
  // Sitting on a stage this user can decide: it is squarely still on them.
  if (canActOnCurrentStage(item, workflows, user)) return "Under Review";

  const wf = workflowOf(item, workflows);
  if (!wf) return item.status;
  const currentIdx = stageIndexOf(item, wf);
  if (currentIdx < 0) return item.status;

  // Past their own stage means their part cleared. Someone who owns no stage at
  // all — a Creator — has cleared their part once the first review has passed,
  // which is why the threshold is the opening stage rather than -1: at stage one
  // nothing has been approved yet and the item is genuinely still under review.
  const mine = myStageIndex(wf, user);
  const threshold = mine >= 0 ? mine : 0;
  return currentIdx > threshold ? "Approved" : "Under Review";
};

/** What a bucket means to the person reading it. */
export const bucketHint = (status: string, permissions: ApiPermissions | null): string => {
  const literal = seesLiteralStatuses(permissions);
  switch (status) {
    case "Draft":
      return "Not submitted yet.";
    case "Under Review":
      return literal
        ? "Submitted and awaiting a decision at some stage of its workflow."
        : "Waiting on you, or on a stage it has not reached you through yet.";
    case "Approved":
      return literal
        ? "Every stage has signed off. Waiting to be published."
        : "Cleared your part — approved at your stage, or fully approved and awaiting publication.";
    case "Rejected":
      return "Sent back for changes.";
    default:
      return "Published to the public agenda.";
  }
};
