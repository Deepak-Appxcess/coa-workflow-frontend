// Shared UI domain types. All data is loaded from the backend API at runtime
// (see lib/services.ts + lib/adapters.ts); there is no mock/seed data here.

export interface Member {
  id: string;
  name: string;
  email: string;
  role: 'Admin' | 'Department Admin' | 'City Council Admin' | 'Planning Commission' | 'City Clerk' | 'Creator' | 'Reviewer' | 'Approver' | 'Viewer';
  avatar?: string;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string;
  members: Member[];
}

export interface Template {
  id: string;
  name: string;
  description: string;
  departmentId: string;
  departmentName: string;
  createdBy: string;
  lastModified: string;
  status: 'Active' | 'Inactive';
  fields: string[];
  html_layout?: string;
}

// A department authorized for a workflow stage. An empty memberIds list means
// the whole department is authorized (resolved live against current membership).
export interface StageDepartment {
  departmentId: string;
  departmentName?: string;
  memberIds: string[];
  members?: { id: string; name: string }[];
}

export interface WorkflowStage {
  id: string;
  name: string; // e.g., 'Draft', 'Department Review', 'Legal Review', 'Final Approval', 'Published'
  assignedRoles: string[];
  assignedUsers: string[];
  assignedUserIds?: string[]; // flat resolved members (for agenda authorization)
  assignedDepartments?: StageDepartment[];
  approvalRule: 'All must approve' | 'Any single approval' | 'Majority approval' | 'No approval required';
  commentsCount: number;
}

export interface Workflow {
  id: string;
  name: string;
  departmentId: string;
  departmentName: string;
  departmentIds?: string[];    // multi-department scope (empty -> org-wide)
  departmentNames?: string[];
  meetingType?: string; // 'City Council' | 'Planning Commission'
  /** ISO creation timestamp, kept so the list can lead with the newest. */
  createdAtIso?: string;
  stages: WorkflowStage[];
}

export interface Comment {
  id: string;
  author: string;
  role: string;
  text: string;
  date: string;
}

export interface ReadingBlock {
  id: string;
  type: string;
  text: string;
  page: number;
  bbox?: number[];
  altText?: string;
  isDecorative?: boolean;
  tableData?: string[][];
}

export interface Attachment {
  id: string;
  name: string;
  size: string;
  type: string;
  kind?: string; // PDF | Video | Audio | Document | Image | Other
  downloadUrl?: string;
  fileKey?: string;

  // Accessibility fields
  preflightStatus?: string | null;
  preflightReport?: any;
  remediationStatus?: string | null;
  ocrRun?: boolean;
  accessibilityReport?: {
    errors: { rule: string; message: string; standard: string }[];
    warnings: { rule: string; message: string; standard: string }[];
    is_valid: boolean;
  } | null;
  accessibleTranscript?: string | null;
  readingOrder?: ReadingBlock[] | null;
  remediatedFileKey?: string | null;
  version?: number;
  responsibleReviewer?: any;
}

export interface ApprovalHistoryItem {
  id: string;
  user: string;
  role: string;
  action: 'Created' | 'Approved' | 'Rejected' | 'Changes Requested' | 'Published';
  date: string;
  comment?: string;
}

export interface ReviewSummary {
  id: string;
  user: { id: string; name: string };
  decision: string;
}

// A single cross-agenda audit-log event (flattened approval history) for the
// Audit Reports page.
export interface AuditLogEntry {
  id: string;
  agendaId: string;
  agendaTitle: string;
  departmentName: string;
  user: string;
  role: string;
  action: string;
  comment?: string;
  date: string;       // formatted for display
  timestamp: string;  // raw ISO, for reliable sorting
  stageName?: string; // workflow stage the event happened on
  fromStatus?: string; // status before this event (absent on legacy rows)
  toStatus?: string;   // status after this event
  agendaStatus?: string; // where the agenda stands now, for context
}

export interface AgendaItem {
  id: string;
  title: string;
  departmentId: string;
  departmentName: string;
  templateId: string;
  templateName: string;
  createdBy: string;
  createdAt: string;
  createdAtIso?: string; // raw ISO timestamp, for date math (calendar grouping)
  dueDate: string;
  status: 'Draft' | 'Under Review' | 'Approved' | 'Rejected' | 'Published';
  currentStage: string; // e.g., 'Legal Review'
  content: string;
  recordingUrl?: string; // public recording link (YouTube) set at publish
  comments: Comment[];
  attachments: Attachment[];
  history: ApprovalHistoryItem[];
  reviews?: ReviewSummary[];
  workflowId?: string;
  currentStageId?: string;
}
