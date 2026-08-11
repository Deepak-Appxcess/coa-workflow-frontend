"use client";

import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Card, Row, Col, Table, Tag, Button, Timeline, Empty, Calendar, Space, Popconfirm, App } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  BranchesOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  CheckCircleOutlined,
  ArrowRightOutlined,
  CheckOutlined,
  CloseOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  LeftOutlined,
  MessageOutlined,
  NotificationOutlined,
  RightOutlined,
  SendOutlined,
  ProfileOutlined,
  ThunderboltOutlined,
  HistoryOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useApp, ModuleType } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { agendaApi, ApiDashboardMetrics } from '../lib/services';
import { auditEntryAdapter } from '../lib/adapters';
import { canActOnCurrentStage, isStageParticipant } from '../lib/stageAuth';
import { can, canAny, canOpenModule, isAdministrator, scopeDescription, scopeLabel } from '../lib/rbac';
import { ACTION_COLOR, STATUS, actionPhrase, statusOf } from '../lib/status';
import { AuditLogEntry, AgendaItem, Workflow } from '../data/mockData';

// The personal work queue shows this many items up front; the rest sit behind
// "View more" so the card stays short no matter how big the queue gets.
const ACTION_PREVIEW_COUNT = 3;

// Status hues come from the shared descriptor table so the dashboard, the review
// board and History cannot drift apart (they had — "Approved" and "Published" were
// the same green here, which is exactly what made the two indistinguishable).
const STATUS_COLOR: Record<string, string> = Object.fromEntries(
  Object.entries(STATUS).map(([name, d]) => [name, d.color])
);

const ACTION_ICON: Record<string, React.ReactNode> = {
  Created: <EditOutlined />,
  Updated: <EditOutlined />,
  Submitted: <SendOutlined />,
  Approved: <CheckCircleOutlined />,
  Rejected: <CloseCircleOutlined />,
  'Changes Requested': <ExclamationCircleOutlined />,
  Advanced: <ArrowRightOutlined />,
  Published: <NotificationOutlined />,
  Commented: <MessageOutlined />,
};

// A single-line "road" showing a workflow's stages and which agendas sit where.
// The traveled part of the road (up to the furthest stage any agenda reached) is
// green; a stop with agendas is highlighted; agenda chips under each stop link to it.
const PipelineTrack: React.FC<{
  workflow: Workflow;
  agendas: AgendaItem[];
  showDept?: boolean;
  onOpen: (id: string) => void;
}> = ({ workflow, agendas, showDept, onOpen }) => {
  const stages = workflow.stages;
  if (!stages.length) return null;

  const idxOf = (a: AgendaItem): number => {
    if (a.currentStageId) {
      const i = stages.findIndex(s => s.id === a.currentStageId);
      if (i >= 0) return i;
    }
    const byName = stages.findIndex(s => s.name === a.currentStage);
    if (byName >= 0) return byName;
    return a.status === 'Published' ? stages.length - 1 : 0;
  };

  const byStage: Record<number, AgendaItem[]> = {};
  let frontier = -1;
  agendas.forEach(a => {
    const i = idxOf(a);
    (byStage[i] ||= []).push(a);
    if (i > frontier) frontier = i;
  });

  const activeCount = agendas.filter(a => a.status !== 'Published').length;
  const badge = agendas.length === 0
    ? { text: 'No agendas yet', cls: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400' }
    : activeCount > 0
    ? { text: `${activeCount} in progress`, cls: 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300' }
    : { text: 'Most recent', cls: 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-300' };

  return (
    <div className="mb-5 last:mb-0">
      <div className="flex items-center gap-2 mb-3">
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 text-indigo-500">
          <BranchesOutlined />
        </span>
        <span className="font-semibold text-sm text-slate-800 dark:text-slate-100">{workflow.name}</span>
        <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${badge.cls}`}>
          {badge.text}
        </span>
      </div>
      <div className="flex items-start overflow-x-auto pb-2 pt-1">
        {stages.map((stage, i) => {
          const items = byStage[i] || [];
          const active = items.length > 0;
          const passed = i < frontier;
          const circleCls = active
            ? 'bg-indigo-600 border-indigo-200 dark:border-indigo-900 text-white'
            : passed
            ? 'bg-emerald-500 border-emerald-200 dark:border-emerald-900 text-white'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700';
          return (
            <div key={stage.id} className="pipeline-stop relative flex flex-col items-center shrink-0" style={{ width: 128, animationDelay: `${i * 70}ms` }}>
              {i < stages.length - 1 && (
                <span
                  className={`absolute top-[16px] h-1 rounded-full ${passed ? 'pipeline-conn-active' : 'bg-slate-200 dark:bg-slate-700'}`}
                  style={{ left: '50%', width: '100%', animationDelay: `${i * 0.22}s` }}
                />
              )}
              <div
                className={`relative z-10 w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold border-2 shadow-sm transition-transform duration-200 hover:scale-110 ${circleCls} ${active ? 'ring-[3px] ring-indigo-100 dark:ring-indigo-500/20 pipeline-stop-active' : ''}`}
              >
                {active ? items.length : passed ? <CheckOutlined className="text-xs" /> : <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />}
              </div>
              <div className={`text-[11px] font-semibold text-center mt-1.5 leading-tight px-1 line-clamp-2 ${active ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400'}`}>
                {stage.name}
              </div>
              <div className="mt-1.5 w-full flex flex-col gap-1 px-1">
                {items.slice(0, 3).map(a => (
                  <button
                    key={a.id}
                    onClick={() => onOpen(a.id)}
                    title={a.title}
                    className="flex items-center gap-1.5 text-[10px] rounded-lg px-2 py-1 text-left font-medium border bg-white dark:bg-slate-900 shadow-sm hover:shadow hover:-translate-y-px hover:border-indigo-300 dark:hover:border-indigo-700 transition-all"
                    style={{ borderColor: (STATUS_COLOR[a.status] || '#cbd5e1') + '55' }}
                  >
                    <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ background: STATUS_COLOR[a.status] || '#94a3b8' }} />
                    <span className="truncate text-slate-600 dark:text-slate-300">{showDept ? `${a.departmentName}: ${a.title}` : a.title}</span>
                  </button>
                ))}
                {items.length > 3 && <span className="text-[9px] text-slate-400 dark:text-slate-500 text-center font-semibold">+{items.length - 3} more</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const relativeTime = (iso: string): string => {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const s = Math.floor((Date.now() - then) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}w ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
};

const timeOfDay = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
};

const ymd = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Content-shaped placeholder for a KPI tile while the dashboard data loads.
// Same height as the real tile, so nothing jumps when the data lands.
const KpiSkeleton: React.FC = () => (
  <Card variant="borderless" className="h-full shadow-sm" styles={{ body: { padding: '12px 14px' } }}>
    <div className="sk h-3 w-20 mb-2" />
    <div className="sk h-7 w-12" />
    {/* Mirrors the progress line, so the tile does not grow when the data lands. */}
    <div className="sk h-1.5 w-full mt-2.5 !rounded-full" />
    <div className="sk h-2.5 w-24 mt-1" />
  </Card>
);

export const DashboardView: React.FC = () => {
  const { workflows, agendaItems, setActiveModule, setSelectedAgendaIdForReview, refreshData, loadingData } = useApp();
  const { user, permissions } = useAuth();
  const { message } = App.useApp();
  const [audit, setAudit] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);
  // Tiles come from the server already filtered to this user's RBAC scope. The
  // client used to count `agendaItems` itself, which was the whole organisation's
  // list — so a Creator with 3 agendas read "7 pending".
  const [metrics, setMetrics] = useState<ApiDashboardMetrics | null>(null);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  // Collapsed by default: only ACTION_PREVIEW_COUNT items show until "View more".
  const [showAllActionItems, setShowAllActionItems] = useState(false);
  // Day clicked in the Activity Calendar; its log takes over the Recent Activity
  // card until cleared (null = show the default recent feed).
  const [selectedCalDay, setSelectedCalDay] = useState<string | null>(null);

  // ---- What this dashboard is, for this user ----
  //
  // Decided once, from the permission envelope the server issued, and read by
  // every section below. The dashboard used to be one fixed layout: a Creator who
  // can neither review nor publish still got the review and publish queues, and
  // tiles that navigated to modules their sidebar does not offer. Role was also
  // being re-derived here by matching role *names*, which drifts from `rbac.ts`
  // the moment a role is added server-side.
  const isAdmin = isAdministrator(permissions);
  const canPublish = can(permissions, 'agenda.publish');
  const canDraft = canAny(permissions, 'agenda.create', 'agenda.edit_own');
  const canSeeWorkflows = canOpenModule(permissions, 'workflows');
  const canSeeHistory = canOpenModule(permissions, 'reports');
  // Reviewing is part of this user's job somewhere in the process — not "has
  // something to review this minute", so the queue does not flicker in and out as
  // items move, and an idle reviewer still sees where their work will arrive.
  const reviewsAgendas = isStageParticipant(workflows, user);
  // Two queues, two different owners. Someone who only publishes has no use for
  // the review list, and vice versa; whoever has neither loses the card entirely.
  const showQueues = reviewsAgendas || canPublish;
  // `reviewsAgendas` reads the workflows, which arrive with the rest of the data,
  // so it answers "no" for everyone until they land. Holding the column open while
  // that is still true keeps the row in the shape most roles end up with, instead
  // of laying out full-width and then halving a moment later.
  const queuesColumnPresent = showQueues || loadingData;
  // Both halves, or neither-yet while the data loads, get the combined heading.
  const queuesTitle = reviewsAgendas === canPublish
    ? 'Review & Publish Queues'
    : reviewsAgendas ? 'Review Queue' : 'Publish Queue';

  /** A tile only navigates where this user may actually go. */
  const moduleIfAllowed = (m: ModuleType): ModuleType | undefined =>
    canOpenModule(permissions, m) ? m : undefined;

  // Does an agenda currently need THIS user to act (review / approve / reject)?
  // Delegates to the shared check that mirrors the backend's per-stage rule, so the
  // queue only ever lists items whose Approve/Reject the server will actually accept
  // — a role alone (Admin, Department Admin, City Clerk) is not a global override.
  const needsMyAction = useCallback((item: AgendaItem): boolean => {
    if (item.status !== 'Under Review') return false;
    return canActOnCurrentStage(item, workflows, user);
  }, [workflows, user]);

  const myActionItems = useMemo(() => agendaItems.filter(needsMyAction), [agendaItems, needsMyAction]);

  // A rejected agenda is sent back to a stage; whoever owns that stage (its assigned
  // members/roles, or the creator) is responsible for fixing and re-submitting it.
  const needsMyFix = useCallback((item: AgendaItem): boolean => {
    if (item.status !== 'Rejected') return false;
    if (user?.name && item.createdBy === user.name) return true;
    const wf = workflows.find(w => String(w.id) === String(item.workflowId));
    const stage = wf?.stages.find(s => s.name === item.currentStage);
    if (stage?.assignedUserIds?.length) return stage.assignedUserIds.includes(String(user?.id));
    if (stage) return isAdmin || stage.assignedRoles.includes(user?.role || '');
    return isAdmin;
  }, [workflows, user, isAdmin]);
  const myRejectedItems = useMemo(() => agendaItems.filter(needsMyFix), [agendaItems, needsMyFix]);

  const localDrafts = useMemo(
    () => agendaItems.filter(i => i.status === 'Draft' && !!user?.name && i.createdBy === user.name).length,
    [agendaItems, user]
  );
  // Prefer the server's count; fall back to the local list only while it loads.
  const myDrafts = metrics?.my_drafts ?? localDrafts;

  const quickAct = useCallback(async (item: AgendaItem, kind: 'approve' | 'reject') => {
    setActingId(item.id);
    try {
      if (kind === 'approve') await agendaApi.approve(Number(item.id));
      else await agendaApi.reject(Number(item.id));
      message.success(kind === 'approve' ? `Approved “${item.title}”` : `Rejected “${item.title}”`);
      await refreshData();
    } catch (e: any) {
      message.error(e?.message || 'Action failed');
    } finally {
      setActingId(null);
    }
  }, [message, refreshData]);

  const firstName = (user?.first_name || user?.name || 'there').split(' ')[0];
  const greeting = (() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  })();

  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingAudit(true);
      try {
        // Server-side scoped: this returns only events on agendas the user may read.
        const page = await agendaApi.auditLog({ size: 500 });
        if (!active) return;
        const rows = page.items
          .map(auditEntryAdapter)
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setAudit(rows);
      } catch {
        if (active) setAudit([]);
      } finally {
        if (active) setLoadingAudit(false);
      }
    })();
    return () => { active = false; };
  }, []);

  // Metrics reload alongside the agenda list, so a quick approve/reject from the
  // work queue moves the tiles too instead of leaving them stale until refresh.
  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingMetrics(true);
      try {
        const m = await agendaApi.dashboardMetrics();
        if (active) setMetrics(m);
      } catch {
        if (active) setMetrics(null);
      } finally {
        if (active) setLoadingMetrics(false);
      }
    })();
    return () => { active = false; };
  }, [agendaItems]);

  // ---- KPIs ----
  // Every one of these is scoped by the server. `by_status` also drives the chips,
  // so the tiles and the queues below can never report different totals.
  const totalAgendas = metrics?.total ?? agendaItems.length;
  const pendingReviews = metrics?.under_review ?? 0;
  const approvedAgendas = metrics?.approved ?? 0;
  const publishedAgendas = metrics?.published ?? 0;
  const approvalRate = metrics?.approval_rate ?? null;
  const workflowProgress = metrics?.workflow_progress ?? null;

  // ---- Agendas grouped by due date, for the calendar ----
  const agendasByDueDate = useMemo(() => {
    const map: Record<string, AgendaItem[]> = {};
    agendaItems.forEach(i => {
      if (!i.dueDate) return;
      (map[i.dueDate] ||= []).push(i);
    });
    return map;
  }, [agendaItems]);

  // ---- Audit activity grouped by calendar day (newest first within a day) ----
  const activityByDay = useMemo(() => {
    const map: Record<string, AuditLogEntry[]> = {};
    audit.forEach(e => {
      const k = e.timestamp.slice(0, 10);
      (map[k] ||= []).push(e);
    });
    return map;
  }, [audit]);

  // ---- Items needing attention (overdue / due soon) ----
  const attentionItems = useMemo(() => {
    const today = ymd(new Date());
    const soon = new Date();
    soon.setDate(soon.getDate() + 7);
    const soonYmd = ymd(soon);
    return agendaItems
      .filter(i => i.dueDate && i.status !== 'Published' && i.status !== 'Rejected' && i.dueDate <= soonYmd)
      .map(i => ({ ...i, overdue: i.dueDate < today }))
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }, [agendaItems]);

  const recentActivity = useMemo(() => audit.slice(0, 5), [audit]);
  const pendingItems = useMemo(() => agendaItems.filter(i => i.status === 'Under Review'), [agendaItems]);
  // Approved is a *different* queue from pending, with a different next action
  // (publish, not review). Showing them as separate lists is what makes the two
  // states legible; a single "in progress" table hid the distinction entirely.
  const approvedItems = useMemo(() => agendaItems.filter(i => i.status === 'Approved'), [agendaItems]);

  // Road tracking: every agenda in a workflow *that this user may see* — the list
  // arrives RBAC-scoped from the server, so the track matches the tiles above it.
  // Prefer in-flight agendas; if none are moving, fall back to the most recent
  // agenda's pipeline instead of an empty message.
  const pipelineTracks = useMemo(() => {
    const withWorkflow = agendaItems.filter(a => !!a.workflowId);
    const inFlight = withWorkflow.filter(a => a.status !== 'Published');

    let source = inFlight;
    if (source.length === 0 && withWorkflow.length > 0) {
      // Nothing in progress — show the workflow of the most recent agenda.
      const latest = [...withWorkflow].sort(
        (a, b) => String(b.createdAtIso || b.dueDate || '').localeCompare(String(a.createdAtIso || a.dueDate || ''))
      )[0];
      source = withWorkflow.filter(a => String(a.workflowId) === String(latest.workflowId));
    }

    const tracks = workflows
      .map(w => ({ workflow: w, agendas: source.filter(a => String(a.workflowId) === String(w.id)) }))
      .filter(t => t.agendas.length > 0);

    // Truly nothing yet: still show the first workflow's stage structure (empty).
    if (tracks.length === 0 && workflows.length > 0) {
      return [{ workflow: workflows[0], agendas: [] as AgendaItem[] }];
    }
    return tracks;
  }, [agendaItems, workflows]);

  const openAgenda = useCallback((agendaId: string) => {
    setSelectedAgendaIdForReview(agendaId);
    setActiveModule('agenda');
  }, [setSelectedAgendaIdForReview, setActiveModule]);

  // Org-level tiles (departments, members, templates, workflows) only mean anything
  // to someone who can open those modules; for a Creator they were four numbers
  // about parts of the system they cannot reach. Each is gated on the same
  // permission that shows its sidebar entry.
  // Share of the scope's agendas that are in a given state, as a percentage — the
  // fill for a tile's progress line. Guards the empty scope, where every count is
  // zero and a bar would otherwise be drawing 0/0.
  const shareOfTotal = (n: number): number =>
    totalAgendas > 0 ? Math.round((n / totalAgendas) * 100) : 0;

  const kpis = [
    {
      title: 'Total Agendas',
      value: totalAgendas,
      icon: <ProfileOutlined className="text-blue-500" />,
      module: moduleIfAllowed('agenda'),
      // The bar on the total reads as completion: how much of the scope has made
      // it all the way to published.
      progress: shareOfTotal(publishedAgendas),
      progressColor: STATUS.Published.color,
      progressNote: `${publishedAgendas} of ${totalAgendas} published`,
    },
    // The review tile is a number about a decision this user does not take unless
    // they review; for everyone else it is someone else's backlog.
    reviewsAgendas && {
      title: STATUS['Under Review'].label,
      value: pendingReviews,
      icon: <ClockCircleOutlined style={{ color: STATUS['Under Review'].color }} />,
      color: pendingReviews > 0 ? STATUS['Under Review'].color : undefined,
      module: moduleIfAllowed('agenda'),
      progress: shareOfTotal(pendingReviews),
      progressColor: STATUS['Under Review'].color,
      progressNote: `${shareOfTotal(pendingReviews)}% of your agendas`,
    },
    {
      // Distinct hue and icon: this is the tile that used to be indistinguishable
      // from Published.
      title: STATUS.Approved.longLabel,
      value: approvedAgendas,
      icon: <CheckOutlined style={{ color: STATUS.Approved.color }} />,
      color: approvedAgendas > 0 ? STATUS.Approved.color : undefined,
      module: moduleIfAllowed('agenda'),
      progress: shareOfTotal(approvedAgendas),
      progressColor: STATUS.Approved.color,
      progressNote: `${shareOfTotal(approvedAgendas)}% awaiting publication`,
    },
    {
      title: STATUS.Published.label,
      value: publishedAgendas,
      icon: <CheckCircleOutlined style={{ color: STATUS.Published.color }} />,
      color: STATUS.Published.color,
      module: moduleIfAllowed('agenda'),
      progress: shareOfTotal(publishedAgendas),
      progressColor: STATUS.Published.color,
      progressNote: `${shareOfTotal(publishedAgendas)}% of your agendas`,
    },
    // Approval rate is a supervisory measure — it reads as a personal score to a
    // Creator, whose own submissions make up the whole denominator.
    (isAdmin || reviewsAgendas) && {
      title: 'Approval Rate',
      value: approvalRate ?? '—',
      suffix: approvalRate !== null ? '%' : '',
      icon: <ThunderboltOutlined className="text-rose-500" />,
      module: moduleIfAllowed('reports'),
      progress: approvalRate ?? 0,
      progressColor: '#f43f5e',
      progressNote: metrics
        ? `${metrics.decisions['Approved'] ?? 0} of ${metrics.decisions_total} decisions`
        : 'approvals share',
    },
    // Depth through workflow stages means nothing to a role that takes no part in
    // a workflow and cannot open one.
    (canSeeWorkflows || reviewsAgendas) && {
      title: 'Workflow Progress',
      value: workflowProgress ?? '—',
      suffix: workflowProgress !== null ? '%' : '',
      icon: <BranchesOutlined className="text-fuchsia-500" />,
      module: moduleIfAllowed('workflows'),
      progress: workflowProgress ?? 0,
      progressColor: '#d946ef',
      progressNote: 'average depth through stages',
    },
  ].filter(Boolean) as {
    title: string; value: number | string; suffix?: string;
    icon: React.ReactNode; color?: string; module?: ModuleType;
    progress: number; progressColor: string; progressNote: string;
  }[];

  // The two bottom tables render one composite column per row: full title on the
  // first line (wraps, never truncated), metadata stacked beneath, and the stage
  // tag / due date pinned to the right — so long agenda names always show in full.
  // One column shape for both queues. The status chip carries the descriptor's own
  // colour and hover text, so "Pending Review" and "Approved" never read alike.
  const queueColumns = [
    {
      key: 'item', title: 'Agenda',
      render: (_: unknown, r: AgendaItem) => {
        const s = statusOf(r.status);
        return (
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 leading-snug break-words min-w-0">{r.title}</span>
              <span
                title={s.meaning}
                className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full shrink-0 whitespace-nowrap"
                style={{ background: `${s.color}1f`, color: s.color }}
              >
                {s.label}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
              {r.currentStage && <span className="font-medium text-slate-500 dark:text-slate-400">{r.currentStage}</span>}
              <span>{r.departmentName}{r.createdBy ? ` · ${r.createdBy}` : ''}</span>
            </div>
          </div>
        );
      }
    },
  ];

  const attentionColumns = [
    {
      key: 'item', title: 'Agenda',
      render: (_: unknown, r: AgendaItem & { overdue: boolean }) => (
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <span className="inline-flex items-start gap-1.5 min-w-0">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 mt-[5px] ${r.overdue ? 'bg-rose-500' : 'bg-amber-500'}`} />
              <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 leading-snug break-words min-w-0">{r.title}</span>
            </span>
            <span
              title={r.overdue ? 'Overdue' : 'Due soon'}
              className={`text-xs whitespace-nowrap tabular-nums font-semibold shrink-0 ${r.overdue ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}
            >
              {r.dueDate ? new Date(`${r.dueDate}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}
            </span>
          </div>
          <div className="pl-3 text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">{r.departmentName}</div>
        </div>
      )
    },
  ];

  return (
    <div className="space-y-4 animate-fadeIn dashboard-root">
      <style>{`
        .dashboard-root .ant-card-body { padding: 14px 16px; }
        .dashboard-root .ant-card-head { min-height: 38px; padding: 0 16px; }
        .dashboard-root .ant-card-head-title { font-size: 12px; font-weight: 600; padding: 9px 0; }
        .dashboard-root .dashboard-calendar .ant-picker-panel { border-top: 0; }
      `}</style>

      {/* Personal work queue — the first thing you see on login */}
      <Card
        variant="borderless"
        className="shadow-sm border-l-4 border-l-indigo-500 dark:bg-slate-900"
        styles={{ body: { padding: 16 } }}
      >
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-base font-bold m-0 text-slate-800 dark:text-slate-100">{greeting}, {firstName} 👋</h2>
            <p className="text-slate-500 dark:text-slate-400 text-xs m-0 mt-0.5">
              {myActionItems.length > 0
                ? <>You have <span className="font-semibold text-amber-600 dark:text-amber-400">{myActionItems.length} item{myActionItems.length === 1 ? '' : 's'}</span> waiting for your review.</>
                : "You're all caught up — nothing needs your review right now."}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => setActiveModule('agenda')} className="text-left rounded-lg px-2.5 py-1 bg-amber-50 dark:bg-amber-500/10 border border-amber-100 dark:border-amber-500/20 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors">
              <div className="text-base font-bold leading-none text-amber-600 dark:text-amber-400">{myActionItems.length}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-700/80 dark:text-amber-300/70">Awaiting you</div>
            </button>
            <button onClick={() => setActiveModule('agenda')} className="text-left rounded-lg px-2.5 py-1 bg-rose-50 dark:bg-rose-500/10 border border-rose-100 dark:border-rose-500/20 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors">
              <div className="text-base font-bold leading-none text-rose-600 dark:text-rose-400">{attentionItems.length}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700/80 dark:text-rose-300/70">Due soon</div>
            </button>
            {myRejectedItems.length > 0 && (
              <button onClick={() => setActiveModule('agenda')} className="text-left rounded-lg px-2.5 py-1 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors">
                <div className="text-base font-bold leading-none text-rose-700 dark:text-rose-300">{myRejectedItems.length}</div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700/80 dark:text-rose-300/70">Sent back</div>
              </button>
            )}
            {/* A draft count means nothing to a role that cannot author agendas. */}
            {canDraft && (
              <button onClick={() => setActiveModule('agenda')} className="text-left rounded-lg px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors">
                <div className="text-base font-bold leading-none text-slate-600 dark:text-slate-300">{myDrafts}</div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">My drafts</div>
              </button>
            )}
          </div>
        </div>

        {myActionItems.length > 0 ? (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {(showAllActionItems ? myActionItems : myActionItems.slice(0, ACTION_PREVIEW_COUNT)).map(item => (
              <div key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 py-2">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-lg shrink-0 bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center">
                    <ClockCircleOutlined />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm truncate text-slate-800 dark:text-slate-100">{item.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                      <span>{item.departmentName || '—'}</span>
                      <span>·</span>
                      <Tag color="orange" className="!m-0 !text-[10px] !leading-4">{item.currentStage}</Tag>
                      {item.dueDate && <span>· Due {item.dueDate}</span>}
                    </div>
                  </div>
                </div>
                <Space size={4} className="shrink-0 flex-wrap">
                  <Popconfirm title="Approve this agenda?" okText="Approve" onConfirm={() => quickAct(item, 'approve')}>
                    <Button size="small" type="primary" ghost icon={<CheckOutlined />} loading={actingId === item.id}>Approve</Button>
                  </Popconfirm>
                  <Popconfirm title="Reject this agenda?" okText="Reject" okButtonProps={{ danger: true }} onConfirm={() => quickAct(item, 'reject')}>
                    <Button size="small" danger icon={<CloseOutlined />} loading={actingId === item.id}>Reject</Button>
                  </Popconfirm>
                  <Button size="small" icon={<ArrowRightOutlined />} onClick={() => { setSelectedAgendaIdForReview(item.id); setActiveModule('agenda'); }}>Open</Button>
                </Space>
              </div>
            ))}
            {myActionItems.length > ACTION_PREVIEW_COUNT && (
              <div className="pt-2 text-center">
                <Button type="link" size="small" onClick={() => setShowAllActionItems(v => !v)}>
                  {showAllActionItems
                    ? 'Show less'
                    : `View more (${myActionItems.length - ACTION_PREVIEW_COUNT}) →`}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-medium">
            <CheckCircleOutlined /> All caught up! Nothing is waiting on you.
          </div>
        )}

        {myRejectedItems.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-600 dark:text-rose-400 mb-1">
              <CloseCircleOutlined /> Rejected — sent back for your fix
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myRejectedItems.slice(0, 5).map(item => (
                <div key={item.id} className="flex items-center gap-3 py-2">
                  <div className="w-8 h-8 rounded-lg shrink-0 bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 flex items-center justify-center">
                    <CloseCircleOutlined />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm truncate text-slate-800 dark:text-slate-100">{item.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                      <span>{item.departmentName || '—'}</span>
                      <span>·</span>
                      <Tag color="error" className="!m-0 !text-[10px] !leading-4">Back at: {item.currentStage}</Tag>
                    </div>
                  </div>
                  <Button size="small" icon={<ArrowRightOutlined />} onClick={() => { setSelectedAgendaIdForReview(item.id); setActiveModule('agenda'); }}>Open &amp; fix</Button>
                </div>
              ))}
              {myRejectedItems.length > 5 && (
                <div className="pt-2 text-center">
                  <Button type="link" size="small" onClick={() => setActiveModule('agenda')}>View all {myRejectedItems.length} rejected →</Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      <div className="min-w-0">
        <h2 className="text-base font-bold m-0 text-slate-800 dark:text-slate-100">Operations Dashboard</h2>
        {/* Every number below is scoped. Saying so removes the ambiguity that made
            a Creator read the org-wide pending count as their own. */}
        <p className="text-slate-500 dark:text-slate-400 text-xs m-0 flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide">
            {scopeLabel(metrics?.scope ?? permissions?.data_scope)}
          </span>
          <span>{scopeDescription(metrics?.scope ?? permissions?.data_scope)}</span>
        </p>
      </div>

      {/* KPI tiles — label, value, icon, and a one-line meaning. Click one to drill
          into its module. Two per row on phones, scaling up to four on desktop. */}
      <Row gutter={[12, 12]}>
        {(loadingData || loadingMetrics)
          // One placeholder per tile this role actually gets, not a fixed eight.
          ? Array.from({ length: kpis.length }).map((_, i) => (
              <Col key={`sk-${i}`} xs={12} sm={12} md={8} lg={8} xl={4}><KpiSkeleton /></Col>
            ))
          : kpis.map(k => {
          const clickable = !!k.module;
          return (
            // Six tiles: two per row on a phone, three from md, all six in a row on
            // a wide screen. Every tile now holds the same three things — label,
            // value, progress line — so they are the same height by construction
            // rather than by luck, which is what the descriptions used to break.
            <Col key={k.title} xs={12} sm={12} md={8} lg={8} xl={4}>
              <Card
                variant="borderless"
                onClick={clickable ? () => setActiveModule(k.module!) : undefined}
                title={undefined}
                className={`h-full shadow-sm transition-shadow duration-300 ${clickable ? 'cursor-pointer hover:shadow-md hover:ring-1 hover:ring-indigo-200 dark:hover:ring-indigo-800' : ''}`}
                styles={{ body: { padding: '12px 14px' } }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div
                      className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold leading-tight truncate"
                      title={k.title}
                    >
                      {k.title}
                    </div>
                    <div className="text-[20px] leading-6 font-bold text-slate-800 dark:text-slate-100 mt-0.5" style={{ color: k.color }}>
                      {k.value}{k.suffix}
                    </div>
                  </div>
                  <div className="text-base shrink-0 opacity-80 mt-0.5">{k.icon}</div>
                </div>

                {/* The number says how many; the line says how much of the whole,
                    which is the question a bare count always provokes. */}
                <div className="mt-2.5" title={k.progressNote}>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: `${Math.min(100, Math.max(0, k.progress))}%`,
                        background: k.progressColor,
                      }}
                    />
                  </div>
                  <div className="mt-1 text-[10px] text-slate-400 dark:text-slate-500 truncate">
                    {k.progressNote}
                  </div>
                </div>
              </Card>
            </Col>
          );
        })}
      </Row>

      {/* Road tracking — where each agenda sits in its workflow pipeline.
          A stage-by-stage picture of the approval process is for the people who
          move things through it. A Viewer holds no workflow module and takes no
          part in any stage; for them this is a diagram of someone else's process. */}
      {(canSeeWorkflows || reviewsAgendas) && (
      <Card
        title={
          <span className="flex items-center gap-2">
            <BranchesOutlined className="text-indigo-500" />
            Workflow Pipeline — where every agenda is
          </span>
        }
        variant="borderless"
        className="shadow-sm"
        loading={loadingData}
        extra={canSeeWorkflows
          ? <Button size="small" type="link" onClick={() => setActiveModule('workflows')}>Open workflows →</Button>
          : undefined}
      >
        {pipelineTracks.length > 0 ? (
          <>
            {pipelineTracks.map(({ workflow, agendas }) => (
              <PipelineTrack key={workflow.id} workflow={workflow} agendas={agendas} showDept onOpen={openAgenda} />
            ))}
            <div className="flex flex-wrap items-center gap-4 pt-3 mt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-indigo-600 ring-2 ring-indigo-100 dark:ring-indigo-500/20" /> Agendas here now</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-emerald-500" /> Stage cleared</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full border-2 border-slate-300 dark:border-slate-600 flex items-center justify-center"><span className="w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600" /></span> Not reached yet</span>
              <span className="ml-auto text-slate-400 dark:text-slate-500">Click any agenda to open it</span>
            </div>
          </>
        ) : (
          <div className="text-slate-400 dark:text-slate-400 text-sm py-6 text-center">
            No workflows have been set up yet.
          </div>
        )}
      </Card>
      )}

      {/* Recent activity timeline + department × status */}
      <Row gutter={[12, 12]}>
        <Col xs={24} lg={8}>
          <Card
            title={
              <span>
                <HistoryOutlined className="mr-2 text-indigo-500" />
                {selectedCalDay
                  ? new Date(`${selectedCalDay}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
                  : 'Recent Activity'}
              </span>
            }
            variant="borderless"
            className="shadow-sm h-full flex flex-col"
            styles={{ body: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: 14 } }}
            loading={loadingAudit}
            extra={selectedCalDay
              ? <a onClick={() => setSelectedCalDay(null)}>‹ Recent</a>
              : canSeeHistory ? <a onClick={() => setActiveModule('reports')}>View all</a> : undefined}
          >
            {/* Capped to the calendar card's body height (6-week grid ≈ 390px)
                so long day logs scroll instead of stretching the row. */}
            <div className="flex-1 min-h-0 max-h-[390px] overflow-y-auto pr-1">
              {selectedCalDay ? (() => {
                // Log for the day clicked in the Activity Calendar.
                const selEvents = activityByDay[selectedCalDay] || [];
                const selDue = agendasByDueDate[selectedCalDay] || [];
                if (selEvents.length === 0 && selDue.length === 0) {
                  return (
                    <div className="h-full flex items-center justify-center">
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={<span className="text-xs text-slate-400 dark:text-slate-500">No activity on this day</span>}
                      />
                    </div>
                  );
                }
                return (
                  <div className="space-y-3">
                    {selEvents.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="text-[10px] uppercase tracking-wider font-bold text-slate-400 dark:text-slate-500">
                          Activity Log ({selEvents.length})
                        </div>
                        {selEvents.map(e => {
                          const color = ACTION_COLOR[e.action] || '#94a3b8';
                          return (
                            <div key={e.id} className="flex items-start gap-2">
                              <span
                                className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-[11px]"
                                style={{ background: `${color}20`, color }}
                              >
                                {ACTION_ICON[e.action] || <HistoryOutlined />}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] leading-snug text-slate-700 dark:text-slate-200">
                                  <span className="font-semibold">{e.user}</span> {actionPhrase(e.action)}{' '}
                                  <button
                                    onClick={() => openAgenda(e.agendaId)}
                                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                  >
                                    {e.agendaTitle}
                                  </button>
                                </div>
                                {e.comment && (
                                  <div
                                    className="mt-1 text-[10px] italic leading-snug text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border-l-2 rounded-r px-1.5 py-1"
                                    style={{ borderColor: color }}
                                  >
                                    &ldquo;{e.comment}&rdquo;
                                  </div>
                                )}
                                <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                                  {e.role ? `${e.role} · ` : ''}{timeOfDay(e.timestamp)} · {relativeTime(e.timestamp)}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {selDue.length > 0 && (
                      <div className={`space-y-1 ${selEvents.length > 0 ? 'pt-2 border-t border-slate-100 dark:border-slate-800' : ''}`}>
                        <div className="text-[10px] uppercase tracking-wider font-bold text-slate-400 dark:text-slate-500">
                          Due This Day ({selDue.length})
                        </div>
                        {selDue.map(i => {
                          const sColor = STATUS_COLOR[i.status] || '#9ca3af';
                          return (
                            <button
                              key={i.id}
                              onClick={() => openAgenda(i.id)}
                              className="w-full flex items-center gap-2 text-left px-1.5 py-1 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                            >
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: sColor }} />
                              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate flex-1">{i.title}</span>
                              <span
                                className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full shrink-0"
                                style={{ background: `${sColor}1f`, color: sColor }}
                              >
                                {i.status}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })() : recentActivity.length > 0 ? (
                <Timeline
                  items={recentActivity.map(e => ({
                    color: ACTION_COLOR[e.action] || '#94a3b8',
                    content: (
                      <div className="pb-1">
                        <div className="text-xs text-slate-700 dark:text-slate-200 leading-snug">
                          <span className="font-semibold">{e.user}</span> {actionPhrase(e.action)}{' '}
                          <span className="font-medium text-indigo-600 dark:text-indigo-400">{e.agendaTitle}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-400 mt-0.5">
                          {e.departmentName ? `${e.departmentName} · ` : ''}{relativeTime(e.timestamp)}
                        </div>
                      </div>
                    ),
                  }))}
                />
              ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No activity yet" />}
            </div>
          </Card>
        </Col>
        <Col xs={24} lg={16}>
          <Card title="Activity Calendar — click a day to see its log" variant="borderless" className="shadow-sm h-full" loading={loadingAudit}>
            <div className="dashboard-calendar">
              <Calendar
                fullscreen={false}
                onSelect={(d, { source }) => { if (source === 'date') setSelectedCalDay(d.format('YYYY-MM-DD')); }}
                headerRender={({ value, onChange }) => (
                  <div className="flex items-center justify-between px-1 pb-3">
                    <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{value.format('MMMM YYYY')}</span>
                    <div className="flex items-center gap-1">
                      <Button size="small" type="text" icon={<LeftOutlined />} onClick={() => onChange(value.subtract(1, 'month'))} />
                      <Button size="small" onClick={() => { onChange(dayjs()); setSelectedCalDay(ymd(new Date())); }}>Today</Button>
                      <Button size="small" type="text" icon={<RightOutlined />} onClick={() => onChange(value.add(1, 'month'))} />
                    </div>
                  </div>
                )}
                cellRender={(current: Dayjs, info) => {
                  if (info.type !== 'date') return info.originNode;
                  const key = current.format('YYYY-MM-DD');
                  const events = activityByDay[key] || [];
                  const due = agendasByDueDate[key] || [];
                  if (events.length === 0 && due.length === 0) return null;

                  // Multi-color markers: one dot per action (activity) and per
                  // status (due items), so approved/rejected/published stand out.
                  const actionCounts: Record<string, number> = {};
                  events.forEach(e => { actionCounts[e.action] = (actionCounts[e.action] || 0) + 1; });
                  const dueCounts: Record<string, number> = {};
                  due.forEach(i => { dueCounts[i.status] = (dueCounts[i.status] || 0) + 1; });

                  const segments = [
                    ...Object.entries(actionCounts).map(([action, c]) => ({ color: ACTION_COLOR[action] || '#94a3b8', count: c, label: action })),
                    ...Object.entries(dueCounts).map(([status, c]) => ({ color: STATUS_COLOR[status] || '#9ca3af', count: c, label: `Due · ${status}` })),
                  ];
                  // Up to 3 dots fit in the 40px box; with a "+N" label, only 2 do.
                  const shown = segments.slice(0, segments.length > 3 ? 2 : 3);
                  const extra = segments.length - shown.length;

                  return (
                    <div className="activity-markers flex justify-center items-center gap-[3px] h-2.5 max-w-full overflow-hidden">
                      {shown.map((s, i) => (
                        <span
                          key={i}
                          title={`${s.label} (${s.count})`}
                          className="activity-dot rounded-full shrink-0"
                          style={{ backgroundColor: s.color }}
                        />
                      ))}
                      {extra > 0 && <span className="activity-extra text-[9px] font-bold leading-none">+{extra}</span>}
                    </div>
                  );
                }}
              />
            </div>
            {/* Legend doubles as the key to what each status actually means — hover
                any chip for the sentence. */}
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 px-1">
              {Object.entries(STATUS).map(([name, d]) => (
                <span
                  key={name}
                  title={d.meaning}
                  className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 cursor-help"
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: d.color }} /> {d.label}
                </span>
              ))}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Needs attention + pending review queue */}
      <Row gutter={[12, 12]}>
        {/* Widens to the full row for a role with no queues to sit beside it. */}
        <Col xs={24} lg={queuesColumnPresent ? 12 : 24}>
          <Card
            title={<span><WarningOutlined className="mr-2 text-rose-500" />Needs Attention</span>}
            variant="borderless"
            className="shadow-sm h-full"
          >
            <Table
              columns={attentionColumns}
              dataSource={attentionItems}
              rowKey="id"
              size="small"
              showHeader={false}
              pagination={{ pageSize: 5, hideOnSinglePage: true }}
              locale={{ emptyText: 'No overdue or upcoming items. ' }}
              onRow={(r) => ({ onClick: () => openAgenda(r.id), className: 'cursor-pointer' })}
            />
            <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 px-1 text-[10px] text-slate-400 dark:text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-rose-500" /> Overdue</span>
              <span className="inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> Due soon</span>
              <span className="ml-auto">Click a row to open</span>
            </div>
          </Card>
        </Col>
        {/* Two queues, never merged: pending items need a decision, approved items
            need a publish — different owner, different next click. Each half is
            shown only to the role that owns it, and the card disappears for a role
            that owns neither rather than listing other people's work. */}
        {queuesColumnPresent && (
          <Col xs={24} lg={12}>
            <Card
              loading={loadingData}
              title={
                <span className="flex items-center gap-2">
                  <ClockCircleOutlined style={{ color: canPublish && !reviewsAgendas ? STATUS.Approved.color : STATUS['Under Review'].color }} />
                  {queuesTitle}
                </span>
              }
              variant="borderless"
              className="shadow-sm h-full"
              extra={<span className="text-[11px] text-slate-400 dark:text-slate-500">Click a row to open</span>}
            >
              {reviewsAgendas && (
                <>
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="w-2 h-2 rounded-full" style={{ background: STATUS['Under Review'].color }} />
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {STATUS['Under Review'].label} ({pendingItems.length})
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate">— {STATUS['Under Review'].meaning}</span>
                  </div>
                  <Table
                    columns={queueColumns}
                    dataSource={pendingItems}
                    rowKey="id"
                    size="small"
                    showHeader={false}
                    pagination={{ pageSize: 4, hideOnSinglePage: true }}
                    locale={{ emptyText: 'Nothing pending review.' }}
                    onRow={(r) => ({ onClick: () => openAgenda(r.id), className: 'cursor-pointer' })}
                  />
                </>
              )}

              {canPublish && (
                <>
                  <div className={`flex items-center gap-2 mb-1.5 ${reviewsAgendas ? 'mt-4 pt-3 border-t border-slate-100 dark:border-slate-800' : ''}`}>
                    <span className="w-2 h-2 rounded-full" style={{ background: STATUS.Approved.color }} />
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      {STATUS.Approved.longLabel} ({approvedItems.length})
                    </span>
                  </div>
                  <Table
                    columns={queueColumns}
                    dataSource={approvedItems}
                    rowKey="id"
                    size="small"
                    showHeader={false}
                    pagination={{ pageSize: 4, hideOnSinglePage: true }}
                    locale={{ emptyText: 'Nothing waiting to be published.' }}
                    onRow={(r) => ({ onClick: () => openAgenda(r.id), className: 'cursor-pointer' })}
                  />
                </>
              )}
            </Card>
          </Col>
        )}
      </Row>
    </div>
  );
};
