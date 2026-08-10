// Backend response types + endpoint functions.
import { request, requestBlob, API_BASE, tokenStore, ApiError } from "./api";

// --------------------------------------------------------------------------- //
// API response shapes (snake_case, mirror the Pydantic schemas)
// --------------------------------------------------------------------------- //
export interface ApiUser {
  id: number;
  username: string;
  slug: string;
  email: string;
  first_name: string;
  last_name: string;
  name: string;
  role: string;
  is_active: boolean;
  is_superuser: boolean;
  has_password: boolean;
  phone: string | null;
  avatar_url: string | null;
  department_id: number | null;
  created_at: string;
}

/** How much of the org's data a user's reads are scoped to. Mirrors `rbac.py`. */
export type DataScope = "all" | "department" | "assigned" | "published";

export interface ApiPermissions {
  role: string;
  is_superuser: boolean;
  department_id: number | null;
  data_scope: DataScope;
  /** Module keys this user may open (matches `ModuleType`). */
  modules: string[];
  /** Coarse capability flags, e.g. "agenda.create", "workflow.manage". */
  capabilities: string[];
}

/** Server-computed dashboard tiles, already scoped to the caller's RBAC. */
export interface ApiDashboardMetrics {
  scope: DataScope;
  total: number;
  by_status: Record<string, number>;
  draft: number;
  under_review: number;
  approved: number;
  rejected: number;
  published: number;
  awaiting_my_action: number;
  my_drafts: number;
  sent_back_to_me: number;
  overdue: number;
  due_soon: number;
  /** Live rate over actual review decisions; null until anyone has decided. */
  approval_rate: number | null;
  decisions: Record<string, number>;
  decisions_total: number;
  /** Mean depth of visible items through their workflow, 0-100. */
  workflow_progress: number | null;
}

export interface ApiUserBrief {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface ApiDepartment {
  id: number;
  name: string;
  code: string;
  slug: string;
  description: string;
  created_at: string;
  members: ApiUserBrief[];
  member_count: number;
}

export interface ApiTemplate {
  id: number;
  name: string;
  slug: string;
  description: string;
  status: string;
  fields: string[];
  html_layout: string | null;
  department_id: number;
  department_name: string | null;
  file_key: string | null;
  file_name: string | null;
  file_url: string | null;
  created_by: ApiUserBrief | null;
  created_at: string;
  updated_at: string;
}

export interface ApiStageDepartment {
  department_id: number;
  department_name: string | null;
  member_ids: number[];
  members: ApiUserBrief[];
}

export interface ApiStage {
  id: number;
  name: string;
  order: number;
  assigned_roles: string[];
  approval_rule: string;
  assigned_departments: ApiStageDepartment[];
  assignees: ApiUserBrief[];
}

export interface ApiWorkflow {
  id: number;
  name: string;
  slug: string;
  department_id: number | null;
  department_name: string | null;
  department_ids?: number[];
  department_names?: string[];
  meeting_type: string | null;
  stages: ApiStage[];
  created_at: string;
}

export interface ApiComment {
  id: number;
  text: string;
  author: ApiUserBrief | null;
  created_at: string;
}

export interface ReadingBlock {
  id: string;
  type: string;
  text: string;
  page: number;
  bbox?: number[];
  alt_text?: string;
  is_decorative?: boolean;
  table_data?: string[][];
}

export interface ApiAttachment {
  id: number;
  name: string;
  file_key: string;
  content_type: string | null;
  size_bytes: number | null;
  kind: string;
  download_url: string | null;
  uploaded_by: ApiUserBrief | null;
  created_at: string;
  preflight_status?: string | null;
  preflight_report?: any;
  remediation_status?: string | null;
  ocr_run?: boolean;
  accessibility_report?: {
    errors: { rule: string; message: string; standard: string }[];
    warnings: { rule: string; message: string; standard: string }[];
    is_valid: boolean;
  } | null;
  accessible_transcript?: string | null;
  reading_order?: ReadingBlock[] | null;
  remediated_file_key?: string | null;
  version?: number;
  responsible_reviewer?: ApiUserBrief | null;
}

export interface ApiHistory {
  id: number;
  action: string;
  comment: string | null;
  user: ApiUserBrief | null;
  stage_id: number | null;
  created_at: string;
}

export interface ApiReview {
  id: number;
  user: ApiUserBrief;
  stage_id: number | null;
  decision: string;
  comment: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface ApiAuditEntry {
  id: number;
  agenda_id: number;
  agenda_title: string;
  department_name: string | null;
  action: string;
  comment: string | null;
  user: ApiUserBrief | null;
  stage_id: number | null;
  stage_name: string | null;
  from_status: string | null;
  to_status: string | null;
  agenda_status: string | null;
  created_at: string;
}

export interface ApiAgendaSummary {
  id: number;
  title: string;
  slug: string;
  status: string;
  department_id: number;
  department_name: string | null;
  template_name: string | null;
  current_stage_name: string | null;
  workflow_id: number | null;
  current_stage_id: number | null;
  created_by: ApiUserBrief | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiAgendaDetail extends ApiAgendaSummary {
  content: string;
  recording_url: string | null;
  template_html_layout: string | null;
  workflow_id: number | null;
  current_stage_id: number | null;
  published_at: string | null;
  comments: ApiComment[];
  attachments: ApiAttachment[];
  history: ApiHistory[];
  reviews: ApiReview[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
}

interface LoginResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: ApiUser;
}

// --------------------------------------------------------------------------- //
// Endpoints
// --------------------------------------------------------------------------- //
export const authApi = {
  login: (email: string, password: string) =>
    request<LoginResponse>("/api/auth/login", { method: "POST", body: { email, password }, auth: false }),
  checkEmail: (email: string) =>
    request<{ exists: boolean; has_password: boolean }>("/api/auth/check-email", {
      method: "POST",
      body: { email },
      auth: false,
    }),
  requestOtp: (email: string) =>
    request<{ message: string; dev_otp: string | null }>("/api/auth/request-otp", {
      method: "POST",
      body: { email },
      auth: false,
    }),
  verifyOtp: (email: string, code: string) =>
    request<LoginResponse>("/api/auth/verify-otp", { method: "POST", body: { email, code }, auth: false }),
  me: () => request<ApiUser>("/api/auth/me"),
  // The server's own view of what this user may open and do. The UI gates itself
  // against this rather than re-deriving rules from the role string, so a screen
  // can never offer an action the API will refuse.
  permissions: () => request<ApiPermissions>("/api/auth/permissions"),
  updateProfile: (body: { first_name?: string; last_name?: string; phone?: string | null; avatar_key?: string | null }) =>
    request<ApiUser>("/api/auth/me", { method: "PATCH", body }),
  setPassword: (new_password: string) =>
    request<{ message: string }>("/api/auth/set-password", { method: "POST", body: { new_password } }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ message: string }>("/api/auth/change-password", {
      method: "POST",
      body: { current_password, new_password },
    }),
};

export const departmentsApi = {
  list: () => request<ApiDepartment[]>("/api/departments"),
  create: (body: { name: string; code: string; description?: string }) =>
    request<ApiDepartment>("/api/departments", { method: "POST", body }),
  update: (id: number, body: { name?: string; code?: string; description?: string }) =>
    request<ApiDepartment>(`/api/departments/${id}`, { method: "PATCH", body }),
  remove: (id: number) => request<{ message: string }>(`/api/departments/${id}`, { method: "DELETE" }),
};

export const usersApi = {
  list: (params?: { department_id?: number; role?: string; search?: string; size?: number }) =>
    request<Page<ApiUser>>("/api/users", { query: { size: 200, ...params } }),
  create: (body: {
    email: string;
    first_name: string;
    last_name: string;
    role: string;
    department_id?: number | null;
    password?: string;
  }) => request<ApiUser>("/api/users", { method: "POST", body }),
  update: (
    id: number,
    body: { first_name?: string; last_name?: string; phone?: string; role?: string; department_id?: number | null; is_active?: boolean }
  ) => request<ApiUser>(`/api/users/${id}`, { method: "PATCH", body }),
  deactivate: (id: number) => request<{ message: string }>(`/api/users/${id}`, { method: "DELETE" }),
};

export const templatesApi = {
  list: (params?: { department_id?: number }) =>
    request<Page<ApiTemplate>>("/api/templates", { query: { ...params, size: 200 } }),
  create: (body: {
    name: string;
    description?: string;
    department_id: number;
    fields?: string[];
    status?: string;
    html_layout?: string | null;
    file_key?: string | null;
    file_name?: string | null;
  }) => request<ApiTemplate>("/api/templates", { method: "POST", body }),
  update: (
    id: number,
    body: { name?: string; description?: string; fields?: string[]; status?: string; html_layout?: string | null }
  ) => request<ApiTemplate>(`/api/templates/${id}`, { method: "PATCH", body }),
  remove: (id: number) => request<{ message: string }>(`/api/templates/${id}`, { method: "DELETE" }),
};

export interface StageDepartmentInput {
  department_id: number;
  member_ids: number[]; // empty = whole department
}

export interface WorkflowStageInput {
  name: string;
  order: number;
  assigned_roles: string[];
  approval_rule: string;
  assigned_departments: StageDepartmentInput[];
}

export const workflowsApi = {
  list: (params?: { department_id?: number }) =>
    request<ApiWorkflow[]>("/api/workflows", { query: { ...params } }),
  get: (id: number) => request<ApiWorkflow>(`/api/workflows/${id}`),
  create: (body: { name: string; department_id?: number | null; department_ids?: number[]; meeting_type?: string | null; stages: WorkflowStageInput[] }) =>
    request<ApiWorkflow>("/api/workflows", { method: "POST", body }),
  update: (id: number, body: { name?: string; department_id?: number | null; department_ids?: number[]; meeting_type?: string | null; stages?: WorkflowStageInput[] }) =>
    request<ApiWorkflow>(`/api/workflows/${id}`, { method: "PATCH", body }),
  remove: (id: number) => request<{ message: string }>(`/api/workflows/${id}`, { method: "DELETE" }),
};

export const agendaApi = {
  list: (params?: { department_id?: number; status?: string; assigned_to_me?: boolean; search?: string }) =>
    request<Page<ApiAgendaSummary>>("/api/agenda", { query: { ...params, size: 200 } }),
  get: (id: number) => request<ApiAgendaDetail>(`/api/agenda/${id}`),
  // Exact-layout accessible HTML of the item's whole continuous document (agenda
  // body + attachments): each page reproduced at its original layout as
  // selectable text.
  exactHtmlPath: (id: number, download = false, view?: "reflow" | "exact") => {
    const q = new URLSearchParams();
    if (download) q.set("download", "1");
    if (view) q.set("view", view);
    const s = q.toString();
    return `/api/agenda/${id}/exact-html${s ? `?${s}` : ""}`;
  },
  // Cheap poll: is scanned-page OCR for this item still running in the background?
  exactHtmlStatus: (id: number) =>
    request<{ pending: boolean }>(`/api/agenda/${id}/exact-html/status`),
  // Start OCR for the whole continuous document early (fire-and-forget) — called
  // when the review board opens so the ADA preview is ready with no wait.
  exactHtmlWarm: (id: number) =>
    request<{ pending: boolean }>(`/api/agenda/${id}/exact-html/warm`),
  // Server-rendered PDF. With includeAttachments, each PDF attachment is appended
  // page-by-page after the agenda body (one continuous document).
  pdfBlob: (id: number, includeAttachments = false) =>
    requestBlob(`/api/agenda/${id}/pdf`, { query: { include_attachments: includeAttachments } }),
  // Render the agenda to PDF, store it in S3, and return a shareable presigned URL.
  pdfLink: (id: number, includeAttachments = false) =>
    request<{ url: string; key: string }>(`/api/agenda/${id}/pdf/link`, { query: { include_attachments: includeAttachments } }),
  create: (body: { title: string; department_id: number; template_id?: number; workflow_id?: number; content?: string; due_date?: string }) =>
    request<ApiAgendaDetail>("/api/agenda", { method: "POST", body }),
  update: (id: number, body: Record<string, unknown>) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}`, { method: "PATCH", body }),
  remove: (id: number) => request<{ message: string }>(`/api/agenda/${id}`, { method: "DELETE" }),
  addComment: (id: number, text: string) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}/comments`, { method: "POST", body: { text } }),
  addAttachment: (
    id: number,
    body: { name: string; file_key: string; content_type?: string; size_bytes?: number; kind?: string }
  ) => request<ApiAgendaDetail>(`/api/agenda/${id}/attachments`, { method: "POST", body }),
  deleteAttachment: (id: number, attachmentId: number) =>
    request<{ message: string }>(`/api/agenda/${id}/attachments/${attachmentId}`, { method: "DELETE" }),
  getAccessibility: (id: number, attachmentId: number) =>
    request<ApiAttachment>(`/api/agenda/${id}/attachments/${attachmentId}/accessibility`),
  triggerPreflight: (id: number, attachmentId: number) =>
    request<ApiAttachment>(`/api/agenda/${id}/attachments/${attachmentId}/preflight`, { method: "POST" }),
  triggerOcr: (id: number, attachmentId: number) =>
    request<ApiAttachment>(`/api/agenda/${id}/attachments/${attachmentId}/ocr`, { method: "POST" }),
  remediate: (
    id: number,
    attachmentId: number,
    body: { reading_order: ReadingBlock[]; remediation_status: string; responsible_reviewer_id?: number }
  ) =>
    request<ApiAttachment>(`/api/agenda/${id}/attachments/${attachmentId}/remediate`, { method: "PATCH", body }),
  submit: (id: number, body: { workflow_id?: number; reviewer_ids?: number[]; comment?: string }) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}/submit`, { method: "POST", body }),
  tagReviewers: (id: number, reviewer_ids: number[], comment?: string) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}/reviewers`, { method: "POST", body: { reviewer_ids, comment } }),
  approve: (id: number, comment?: string) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}/approve`, { method: "POST", body: { comment } }),
  reject: (id: number, comment?: string, send_back_stage_id?: number) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}/reject`, { method: "POST", body: { comment, send_back_stage_id } }),
  requestChanges: (id: number, comment?: string) =>
    request<ApiAgendaDetail>(`/api/agenda/${id}/request-changes`, { method: "POST", body: { comment } }),
  publish: (id: number) => request<ApiAgendaDetail>(`/api/agenda/${id}/publish`, { method: "POST" }),
  statusCounts: () => request<Record<string, number>>("/api/agenda/stats/status-counts"),
  // Dashboard tiles computed server-side under the caller's RBAC scope. Counting
  // client-side against the agenda list is what made a Creator's tiles report the
  // whole organisation's totals.
  dashboardMetrics: () => request<ApiDashboardMetrics>("/api/agenda/stats/dashboard"),
  auditLog: (params?: { department_id?: number; action?: string; search?: string; size?: number }) =>
    request<Page<ApiAuditEntry>>("/api/agenda/audit/log", { query: { size: 200, ...params } }),
};

// Unauthenticated endpoints for the public website (published agendas only).
export const publicAgendaApi = {
  listPublished: (params?: { department_id?: number; search?: string; size?: number }) =>
    request<Page<ApiAgendaSummary>>("/api/agenda/public/published", {
      query: { size: 100, ...params },
      auth: false,
    }),
  getPublished: (id: number) =>
    request<ApiAgendaDetail>(`/api/agenda/public/published/${id}`, { auth: false }),
};

// --------------------------------------------------------------------------- //
// Merged master agendas
// --------------------------------------------------------------------------- //
export type MergeIncludeMode = "Content" | "Attachment";

export interface ApiMergeItem {
  id: number;
  agenda_item_id: number;
  agenda_title: string;
  department_name: string | null;
  agenda_status: string;
  include_mode: MergeIncludeMode;
  position: number;
}

export interface ApiMergeSummary {
  id: number;
  title: string;
  slug: string;
  status: string;
  meeting_date: string | null;
  item_count: number;
  has_pdf: boolean;
  published_at: string | null;
  created_by: ApiUserBrief | null;
  created_at: string;
  updated_at: string;
}

export interface ApiMergeDetail extends ApiMergeSummary {
  cover_note: string | null;
  cover_template_id: number | null;
  pdf_url: string | null;
  items: ApiMergeItem[];
}

export interface MergeItemInput {
  agenda_item_id: number;
  include_mode: MergeIncludeMode;
  position: number;
}

export interface MergeBody {
  title?: string;
  meeting_date?: string | null;
  cover_note?: string | null;
  cover_template_id?: number | null;
  items?: MergeItemInput[];
}

export const mergeApi = {
  list: (params?: { status?: string }) =>
    request<Page<ApiMergeSummary>>("/api/merge", { query: { size: 200, ...params } }),
  candidates: (params?: { department_id?: number; search?: string }) =>
    request<Page<ApiAgendaSummary>>("/api/merge/candidates", { query: { size: 200, ...params } }),
  get: (id: number) => request<ApiMergeDetail>(`/api/merge/${id}`),
  create: (body: MergeBody) => request<ApiMergeDetail>("/api/merge", { method: "POST", body }),
  update: (id: number, body: MergeBody) =>
    request<ApiMergeDetail>(`/api/merge/${id}`, { method: "PATCH", body }),
  remove: (id: number) => request<{ message: string }>(`/api/merge/${id}`, { method: "DELETE" }),
  render: (id: number) => request<ApiMergeDetail>(`/api/merge/${id}/render`, { method: "POST" }),
  submit: (id: number) => request<ApiMergeDetail>(`/api/merge/${id}/submit`, { method: "POST" }),
  approve: (id: number) => request<ApiMergeDetail>(`/api/merge/${id}/approve`, { method: "POST" }),
  publish: (id: number) => request<ApiMergeDetail>(`/api/merge/${id}/publish`, { method: "POST" }),
};

export const publicMergeApi = {
  listPublished: () =>
    request<Page<ApiMergeSummary>>("/api/merge/public/published", { query: { size: 100 }, auth: false }),
  getPublished: (id: number) =>
    request<ApiMergeDetail>(`/api/merge/public/published/${id}`, { auth: false }),
  pdfUrl: (id: number) => `${API_BASE}/api/merge/public/published/${id}/pdf`,
};

// --------------------------------------------------------------------------- //
// Scheduled actions
// --------------------------------------------------------------------------- //
export type ScheduleTargetType = "Agenda" | "Merge";
export type ScheduleActionType = "Advance Stage" | "Publish" | "Reminder";
export type ScheduleStatusType = "Pending" | "Done" | "Failed" | "Cancelled";

export interface ApiSchedule {
  id: number;
  target_type: ScheduleTargetType;
  target_id: number;
  target_title: string | null;
  action: ScheduleActionType;
  scheduled_for: string;
  status: ScheduleStatusType;
  note: string | null;
  error: string | null;
  executed_at: string | null;
  created_by: ApiUserBrief | null;
  created_at: string;
}

export const scheduleApi = {
  create: (body: {
    target_type: ScheduleTargetType;
    target_id: number;
    action: ScheduleActionType;
    scheduled_for: string;
    note?: string;
  }) => request<ApiSchedule>("/api/schedules", { method: "POST", body }),
  list: (params?: { target_type?: ScheduleTargetType; target_id?: number; status?: string }) =>
    request<Page<ApiSchedule>>("/api/schedules", { query: { size: 200, ...params } }),
  cancel: (id: number) => request<{ message: string }>(`/api/schedules/${id}`, { method: "DELETE" }),
};

// Fetch an authenticated PDF endpoint as a blob and open it in a new tab.
export async function downloadAuthedPdf(path: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: tokenStore.access ? { Authorization: `Bearer ${tokenStore.access}` } : {},
  });
  if (!res.ok) throw new ApiError(res.status, "Failed to load PDF");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Fetch an authenticated HTML endpoint as a blob and open it in a new tab.
// (A bare window.open can't carry the JWT the staff endpoint requires, so we
// fetch with the auth header first, then open the blob.)
export async function openAuthedHtml(path: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: tokenStore.access ? { Authorization: `Bearer ${tokenStore.access}` } : {},
  });
  if (!res.ok) {
    let detail = "Failed to load accessible HTML";
    try {
      detail = (await res.json()).detail || detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, detail);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Fetch an authenticated endpoint as a blob and save it to disk as `filename`.
export async function downloadAuthedFile(path: string, filename: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: tokenStore.access ? { Authorization: `Bearer ${tokenStore.access}` } : {},
  });
  if (!res.ok) {
    let detail = "Failed to download file";
    try {
      detail = (await res.json()).detail || detail;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, detail);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// --------------------------------------------------------------------------- //
// Meetings — a City Clerk schedules a meeting, invites departments, and each
// invited department approves before creating its agenda for that meeting.
// --------------------------------------------------------------------------- //
export type MeetingStatus = "Draft" | "Open" | "Closed";
export type MeetingDeptStatus = "Invited" | "Approved" | "Declined";

export interface ApiMeetingDepartment {
  id: number;
  department_id: number;
  department_name: string | null;
  status: MeetingDeptStatus;
}

export interface ApiMeeting {
  id: number;
  title: string;
  meeting_type: string | null;
  meeting_date: string | null;
  status: MeetingStatus;
  note: string | null;
  created_by: ApiUserBrief | null;
  departments: ApiMeetingDepartment[];
  created_at: string;
}

export interface MeetingBody {
  title?: string;
  meeting_type?: string | null;
  meeting_date?: string | null;
  note?: string | null;
  status?: MeetingStatus;
  department_ids?: number[];
}

export const meetingApi = {
  list: (params?: { meeting_type?: string }) =>
    request<ApiMeeting[]>("/api/meetings", { query: { ...params } }),
  get: (id: number) => request<ApiMeeting>(`/api/meetings/${id}`),
  create: (body: MeetingBody) => request<ApiMeeting>("/api/meetings", { method: "POST", body }),
  update: (id: number, body: MeetingBody) =>
    request<ApiMeeting>(`/api/meetings/${id}`, { method: "PATCH", body }),
  approve: (id: number, departmentId: number) =>
    request<ApiMeeting>(`/api/meetings/${id}/departments/${departmentId}/approve`, { method: "POST" }),
  decline: (id: number, departmentId: number) =>
    request<ApiMeeting>(`/api/meetings/${id}/departments/${departmentId}/decline`, { method: "POST" }),
  remove: (id: number) => request<{ message: string }>(`/api/meetings/${id}`, { method: "DELETE" }),
};

export type TranslateLang = "EN" | "ES" | "FR" | "ZH";

export const translateApi = {
  translate: (text: string, target_lang: TranslateLang) =>
    request<{ translated: string }>("/api/translate", { method: "POST", body: { text, target_lang } }),
};

export interface ApiOrgSettings {
  notify_submitted: boolean;
  notify_rejected: boolean;
  notify_published: boolean;
  notify_workflow_created: boolean;
  portal_sync: boolean;
  pdf_archiving: boolean;
  updated_at: string;
}

export const settingsApi = {
  get: () => request<ApiOrgSettings>("/api/settings"),
  update: (body: Partial<Omit<ApiOrgSettings, "updated_at">>) =>
    request<ApiOrgSettings>("/api/settings", { method: "PATCH", body }),
};

export const filesApi = {
  presignUpload: (filename: string, content_type: string, prefix = "agenda") =>
    request<{ upload_url: string; key: string; expires_in: number }>("/api/files/presign-upload", {
      method: "POST",
      body: { filename, content_type, prefix },
    }),
};

// Upload a file directly to S3 using a presigned PUT URL, supporting progress tracking.
export function uploadToS3(
  uploadUrl: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

    if (onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error("File upload failed"));
      }
    };

    xhr.onerror = () => {
      reject(new Error("File upload failed"));
    };

    xhr.send(file);
  });
}

// --------------------------------------------------------------------------- //
// Global search (header search bar)
// --------------------------------------------------------------------------- //

// Mirrors app/schema/search.py::SearchEntity on the backend.
export type SearchEntity =
  | "agenda"
  | "meeting"
  | "template"
  | "workflow"
  | "department"
  | "user";

export interface ApiSearchHit {
  type: SearchEntity;
  id: number;
  title: string;
  subtitle: string | null;
  slug: string | null;
  status: string | null;
  department: string | null;
}

export interface ApiSearchResults {
  query: string;
  items: ApiSearchHit[];
  // Per-type totals, which may exceed the number of items returned for that
  // type (the backend caps items at `limit` per type).
  counts: Partial<Record<SearchEntity, number>>;
  total: number;
}

export const searchApi = {
  // `q` must be at least 2 characters or the backend responds 422.
  global: (q: string, params?: { types?: SearchEntity[]; limit?: number }) =>
    request<ApiSearchResults>("/api/search", {
      query: {
        q,
        types: params?.types?.join(","),
        limit: params?.limit,
      },
    }),
};
