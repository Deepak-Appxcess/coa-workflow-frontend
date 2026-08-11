// Map backend API responses into the UI's existing mock-data interfaces so the
// already-built views keep working without changes.
import {
  AgendaItem,
  ApprovalHistoryItem,
  Attachment,
  AuditLogEntry,
  Comment,
  Department,
  Member,
  Template,
  Workflow,
  WorkflowStage,
} from "../data/mockData";
import {
  ApiAgendaDetail,
  ApiAgendaSummary,
  ApiAttachment,
  ApiAuditEntry,
  ApiComment,
  ApiDepartment,
  ApiHistory,
  ApiStage,
  ApiTemplate,
  ApiUserBrief,
  ApiWorkflow,
} from "./services";

const formatDate = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatDay = (iso: string | null): string => {
  if (!iso) return "";
  return iso.slice(0, 10);
};

const humanSize = (bytes: number | null): string => {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
};

const ROLE_VALUES: Member["role"][] = [
  "Department Admin",
  "City Council Admin",
  "Planning Commission",
  "City Clerk",
  "Creator",
  "Reviewer",
  "Approver",
  "Viewer",
];
const asRole = (role: string): Member["role"] =>
  (ROLE_VALUES.includes(role as Member["role"]) ? role : "Viewer") as Member["role"];

export const memberFromBrief = (u: ApiUserBrief): Member => ({
  id: String(u.id),
  name: u.name,
  email: u.email,
  role: asRole(u.role),
});

export const departmentAdapter = (d: ApiDepartment): Department => ({
  id: String(d.id),
  name: d.name,
  code: d.code,
  description: d.description,
  members: d.members.map(memberFromBrief),
});

export const templateAdapter = (t: ApiTemplate): Template => ({
  id: String(t.id),
  name: t.name,
  description: t.description,
  departmentId: String(t.department_id),
  departmentName: t.department_name || "",
  createdBy: t.created_by?.name || "—",
  lastModified: formatDate(t.updated_at),
  status: (t.status as Template["status"]) || "Active",
  fields: t.fields || [],
  html_layout: t.html_layout || "",
});

const stageAdapter = (s: ApiStage): WorkflowStage => ({
  id: String(s.id),
  name: s.name,
  assignedRoles: s.assigned_roles || [],
  assignedUsers: s.assignees.map((a) => a.name),
  assignedUserIds: (s.assignees || []).map((a) => String(a.id)),
  assignedDepartments: (s.assigned_departments || []).map((d) => ({
    departmentId: String(d.department_id),
    departmentName: d.department_name || undefined,
    memberIds: (d.member_ids || []).map(String),
    members: (d.members || []).map((m) => ({ id: String(m.id), name: m.name })),
  })),
  approvalRule: (s.approval_rule as WorkflowStage["approvalRule"]) || "No approval required",
  commentsCount: 0,
});

export const workflowAdapter = (w: ApiWorkflow): Workflow => ({
  id: String(w.id),
  name: w.name,
  departmentId: w.department_id ? String(w.department_id) : "",
  departmentName: w.department_name || "",
  departmentIds: (w.department_ids || (w.department_id ? [w.department_id] : [])).map(String),
  departmentNames: w.department_names || (w.department_name ? [w.department_name] : []),
  meetingType: w.meeting_type || undefined,
  createdAtIso: w.created_at,
  stages: [...w.stages].sort((a, b) => a.order - b.order).map(stageAdapter),
});

/**
 * Newest workflow first.
 *
 * Whoever just created one is looking for it, and the API returns them oldest
 * first — so a new workflow landed at the bottom of a growing list. Ties fall
 * back to the id, which is the creation order too: two workflows saved in the
 * same second would otherwise swap places on every reload.
 */
export const newestWorkflowFirst = (a: Workflow, b: Workflow): number => {
  const at = a.createdAtIso ? Date.parse(a.createdAtIso) : NaN;
  const bt = b.createdAtIso ? Date.parse(b.createdAtIso) : NaN;
  if (!Number.isNaN(at) && !Number.isNaN(bt) && at !== bt) return bt - at;
  return Number(b.id) - Number(a.id);
};

const commentAdapter = (c: ApiComment): Comment => ({
  id: String(c.id),
  author: c.author?.name || "Unknown",
  role: c.author?.role || "",
  text: c.text,
  date: formatDate(c.created_at),
});

const attachmentAdapter = (a: ApiAttachment): Attachment => ({
  id: String(a.id),
  name: a.name,
  size: humanSize(a.size_bytes),
  type: a.kind,
  kind: a.kind,
  downloadUrl: a.download_url || undefined,
  fileKey: a.file_key,
  preflightStatus: a.preflight_status,
  preflightReport: a.preflight_report,
  remediationStatus: a.remediation_status,
  ocrRun: a.ocr_run,
  accessibilityReport: a.accessibility_report,
  accessibleTranscript: a.accessible_transcript,
  readingOrder: a.reading_order
    ? a.reading_order.map((block) => ({
        id: block.id,
        type: block.type,
        text: block.text,
        page: block.page,
        bbox: block.bbox,
        altText: block.alt_text,
        isDecorative: block.is_decorative,
        tableData: block.table_data,
      }))
    : null,
  remediatedFileKey: a.remediated_file_key,
  version: a.version,
  responsibleReviewer: a.responsible_reviewer,
});

const historyAdapter = (h: ApiHistory): ApprovalHistoryItem => ({
  id: String(h.id),
  user: h.user?.name || "System",
  role: h.user?.role || "",
  action: (h.action as ApprovalHistoryItem["action"]) || "Created",
  date: formatDate(h.created_at),
  comment: h.comment || undefined,
});

export const auditEntryAdapter = (a: ApiAuditEntry): AuditLogEntry => ({
  id: String(a.id),
  agendaId: String(a.agenda_id),
  agendaTitle: a.agenda_title,
  departmentName: a.department_name || "",
  user: a.user?.name || "System",
  role: a.user?.role || "",
  action: a.action,
  comment: a.comment || undefined,
  date: formatDate(a.created_at),
  timestamp: a.created_at,
  stageName: a.stage_name || undefined,
  fromStatus: a.from_status || undefined,
  toStatus: a.to_status || undefined,
  agendaStatus: a.agenda_status || undefined,
});

export const agendaSummaryAdapter = (a: ApiAgendaSummary): AgendaItem => ({
  id: String(a.id),
  title: a.title,
  departmentId: String(a.department_id),
  departmentName: a.department_name || "",
  templateId: "",
  templateName: a.template_name || "",
  createdBy: a.created_by?.name || "—",
  createdAt: formatDate(a.created_at),
  createdAtIso: a.created_at,
  dueDate: formatDay(a.due_date),
  status: (a.status as AgendaItem["status"]) || "Draft",
  currentStage: a.current_stage_name || a.status,
  workflowId: a.workflow_id ? String(a.workflow_id) : undefined,
  currentStageId: a.current_stage_id ? String(a.current_stage_id) : undefined,
  content: "",
  comments: [],
  attachments: [],
  history: [],
});

export const agendaDetailAdapter = (a: ApiAgendaDetail): AgendaItem => ({
  ...agendaSummaryAdapter(a),
  content: a.content,
  recordingUrl: a.recording_url || undefined,
  comments: a.comments.map(commentAdapter),
  attachments: a.attachments.map(attachmentAdapter),
  history: a.history.map(historyAdapter),
  reviews: (a.reviews || []).map((r) => ({
    id: String(r.id),
    user: { id: String(r.user?.id), name: r.user?.name || 'Unknown' },
    decision: r.decision,
  })),
});
