"use client";

import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { Card, Row, Col, Table, Tag, Button, Timeline, Empty, Calendar, Space, Popconfirm, App } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  ApartmentOutlined,
  FileTextOutlined,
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
  TeamOutlined,
  ProfileOutlined,
  ThunderboltOutlined,
  HistoryOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { agendaApi } from '../lib/services';
import { auditEntryAdapter } from '../lib/adapters';
import { AuditLogEntry, AgendaItem, Workflow } from '../data/mockData';

// The personal work queue shows this many items up front; the rest sit behind
// "View more" so the card stays short no matter how big the queue gets.
const ACTION_PREVIEW_COUNT = 3;

const STATUS_COLOR: Record<string, string> = {
  Draft: '#9ca3af',
  'Under Review': '#f59e0b',
  Approved: '#10b981',
  Rejected: '#ef4444',
  Published: '#6366f1',
};
const ACTION_COLOR: Record<string, string> = {
  Created: '#94a3b8',
  Submitted: '#06b6d4',
  Approved: '#10b981',
  Rejected: '#ef4444',
  'Changes Requested': '#f59e0b',
  Advanced: '#3b82f6',
  Published: '#6366f1',
  Commented: '#a78bfa',
};
const ACTION_ICON: Record<string, React.ReactNode> = {
  Created: <EditOutlined />,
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
    <div className="mb-7 last:mb-1">
      <div className="flex items-center gap-2 mb-4">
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
            <div key={stage.id} className="pipeline-stop relative flex flex-col items-center shrink-0" style={{ width: 152, animationDelay: `${i * 70}ms` }}>
              {i < stages.length - 1 && (
                <span
                  className={`absolute top-[19px] h-1 rounded-full ${passed ? 'pipeline-conn-active' : 'bg-slate-200 dark:bg-slate-700'}`}
                  style={{ left: '50%', width: '100%', animationDelay: `${i * 0.22}s` }}
                />
              )}
              <div
                className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold border-2 shadow-sm transition-transform duration-200 hover:scale-110 ${circleCls} ${active ? 'ring-4 ring-indigo-100 dark:ring-indigo-500/20 pipeline-stop-active' : ''}`}
              >
                {active ? items.length : passed ? <CheckOutlined className="text-xs" /> : <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />}
              </div>
              <div className={`text-[11px] font-semibold text-center mt-2 leading-tight px-1 line-clamp-2 ${active ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400'}`}>
                {stage.name}
              </div>
              <div className="mt-2 w-full flex flex-col gap-1 px-1.5">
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

const actionPhrase = (action: string): string => {
  switch (action) {
    case 'Created': return 'created';
    case 'Submitted': return 'submitted';
    case 'Approved': return 'approved';
    case 'Rejected': return 'rejected';
    case 'Changes Requested': return 'requested changes on';
    case 'Advanced': return 'advanced';
    case 'Published': return 'published';
    case 'Commented': return 'commented on';
    default: return action.toLowerCase();
  }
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

// Animate a numeric KPI value up from its previous value (from 0 on first render).
// Non-numeric values (e.g. "—" for an undefined approval rate) render as-is.
const CountUp: React.FC<{ value: number | string; suffix?: string }> = ({ value, suffix = '' }) => {
  const isNum = typeof value === 'number' && Number.isFinite(value);
  const target = isNum ? (value as number) : 0;
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    if (!isNum) return;
    const reduce = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setDisplay(target); fromRef.current = target; return; }
    const from = fromRef.current;
    const duration = 750;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
      setDisplay(Math.round(from + (target - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, isNum]);

  return <>{isNum ? display : value}{suffix}</>;
};

// Content-shaped placeholder for a KPI tile while the dashboard data loads.
const KpiSkeleton: React.FC = () => (
  <Card variant="borderless" className="h-full shadow-sm" styles={{ body: { padding: 16 } }}>
    <div className="sk w-10 h-10 !rounded-xl mb-3" />
    <div className="sk h-7 w-14 mb-2" />
    <div className="sk h-3 w-24 mb-3" />
    <div className="sk h-1.5 w-full" />
  </Card>
);

export const DashboardView: React.FC = () => {
  const { departments, templates, workflows, agendaItems, setActiveModule, setSelectedAgendaIdForReview, refreshData, loadingData } = useApp();
  const { user } = useAuth();
  const { message } = App.useApp();
  const [audit, setAudit] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  // Collapsed by default: only ACTION_PREVIEW_COUNT items show until "View more".
  const [showAllActionItems, setShowAllActionItems] = useState(false);
  // Day clicked in the Activity Calendar; its log takes over the Recent Activity
  // card until cleared (null = show the default recent feed).
  const [selectedCalDay, setSelectedCalDay] = useState<string | null>(null);

  const isAdmin = user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin' || user?.role === 'Department Admin';
  // The City Clerk can review/act on any stage, so every in-flight agenda is theirs to see.
  const isCityClerk = user?.role === 'City Clerk';

  // Does an agenda currently need THIS user to act (review / approve / reject)?
  const needsMyAction = useCallback((item: AgendaItem): boolean => {
    if (item.status !== 'Under Review') return false;
    if (isCityClerk) return true; // City Clerk can review/approve/reject at any stage
    const wf = workflows.find(w => String(w.id) === String(item.workflowId));
    const stage = wf?.stages.find(s => s.name === item.currentStage);
    if (stage?.assignedUserIds?.length) return stage.assignedUserIds.includes(String(user?.id));
    if (stage) return isAdmin || stage.assignedRoles.includes(user?.role || '');
    return isAdmin; // no stage info → only admins treat it as actionable
  }, [workflows, user, isAdmin, isCityClerk]);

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

  const myDrafts = useMemo(
    () => agendaItems.filter(i => i.status === 'Draft' && !!user?.name && i.createdBy === user.name).length,
    [agendaItems, user]
  );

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

  // ---- KPIs ----
  const memberCount = useMemo(() => {
    const ids = new Set<string>();
    departments.forEach(d => d.members.forEach(m => ids.add(m.id)));
    return ids.size;
  }, [departments]);

  const countByStatus = useMemo(() => {
    const c: Record<string, number> = {};
    agendaItems.forEach(i => { c[i.status] = (c[i.status] || 0) + 1; });
    return c;
  }, [agendaItems]);

  const pendingReviews = countByStatus['Under Review'] || 0;
  const publishedAgendas = countByStatus['Published'] || 0;
  const rejectedAgendas = countByStatus['Rejected'] || 0;
  const approvalRate = useMemo(() => {
    const decided = publishedAgendas + rejectedAgendas;
    return decided > 0 ? Math.round((publishedAgendas / decided) * 100) : null;
  }, [publishedAgendas, rejectedAgendas]);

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

  // Road tracking: show EVERY agenda that's in a workflow, for all users, so anyone
  // can see where each agenda is. Prefer in-flight agendas; if none are moving, fall
  // back to the most recent agenda's pipeline instead of an empty message.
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

  const totalAgendas = agendaItems.length;
  const pct = (n: number) => (totalAgendas ? Math.round((n / totalAgendas) * 100) : 0);
  // `accent` colours the icon chip + progress bar; `progress` (0–100) shows a real
  // fill for ratio metrics, while count metrics get a subtle decorative bar.
  const kpis = [
    { title: 'Departments', value: departments.length, icon: <ApartmentOutlined />, accent: '#6366f1', module: 'departments' as const },
    { title: 'Members', value: memberCount, icon: <TeamOutlined />, accent: '#8b5cf6', module: 'members' as const },
    { title: 'Templates', value: templates.length, icon: <FileTextOutlined />, accent: '#06b6d4', module: 'templates' as const },
    { title: 'Workflows', value: workflows.length, icon: <BranchesOutlined />, accent: '#0ea5e9', module: 'workflows' as const },
    { title: 'Total Agendas', value: totalAgendas, icon: <ProfileOutlined />, accent: '#3b82f6', module: 'agenda' as const },
    { title: 'Pending Reviews', value: pendingReviews, icon: <ClockCircleOutlined />, accent: '#f59e0b', progress: pct(pendingReviews), module: 'agenda' as const },
    { title: 'Published', value: publishedAgendas, icon: <CheckCircleOutlined />, accent: '#10b981', progress: pct(publishedAgendas), module: 'agenda' as const },
    { title: 'Approval Rate', value: approvalRate ?? '—', suffix: approvalRate !== null ? '%' : '', icon: <ThunderboltOutlined />, accent: '#f43f5e', progress: approvalRate ?? 0, module: 'reports' as const },
  ];

  // The two bottom tables render one composite column per row: full title on the
  // first line (wraps, never truncated), metadata stacked beneath, and the stage
  // tag / due date pinned to the right — so long agenda names always show in full.
  const pendingColumns = [
    {
      key: 'item', title: 'Agenda',
      render: (_: unknown, r: AgendaItem) => (
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 leading-snug break-words min-w-0">{r.title}</span>
            <Tag color="orange" style={{ marginInlineEnd: 0, flexShrink: 0 }}>{r.currentStage}</Tag>
          </div>
          <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
            {r.departmentName}{r.createdBy ? ` · ${r.createdBy}` : ''}
          </div>
        </div>
      )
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
    <div className="space-y-6 animate-fadeIn dashboard-root">
      <style>{`
        .dashboard-root .ant-card-body { padding: 20px; }
        .dashboard-root .ant-card-head { min-height: 48px; padding: 0 20px; }
        .dashboard-root .ant-card-head-title { font-size: 13px; font-weight: 600; padding: 12px 0; }
        .dashboard-root .dashboard-calendar .ant-picker-panel { border-top: 0; }
        /* KPI tiles: the progress bar animates in from the left on render. */
        .dashboard-root .kpi-card .ant-card-body { padding: 16px; }
        .dashboard-root .kpi-bar { transform-origin: left; animation: kpiGrow .8s cubic-bezier(.22,.61,.36,1); }
        @keyframes kpiGrow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        @media (prefers-reduced-motion: reduce) { .dashboard-root .kpi-bar { animation: none; } }
      `}</style>

      {/* Personal work queue — the first thing you see on login */}
      <Card
        variant="borderless"
        className="shadow-sm border-l-4 border-l-indigo-500 dark:bg-slate-900"
        styles={{ body: { padding: 24 } }}
      >
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-bold m-0 text-slate-800 dark:text-slate-100">{greeting}, {firstName} 👋</h2>
            <p className="text-slate-500 dark:text-slate-400 text-xs m-0 mt-0.5">
              {myActionItems.length > 0
                ? <>You have <span className="font-semibold text-amber-600 dark:text-amber-400">{myActionItems.length} item{myActionItems.length === 1 ? '' : 's'}</span> waiting for your review.</>
                : "You're all caught up — nothing needs your review right now."}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => setActiveModule('agenda')} className="text-left rounded-xl px-3 py-1.5 bg-amber-50 dark:bg-amber-500/10 border border-amber-100 dark:border-amber-500/20 hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors">
              <div className="text-lg font-bold leading-none text-amber-600 dark:text-amber-400">{myActionItems.length}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-700/80 dark:text-amber-300/70">Awaiting you</div>
            </button>
            <button onClick={() => setActiveModule('agenda')} className="text-left rounded-xl px-3 py-1.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-100 dark:border-rose-500/20 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors">
              <div className="text-lg font-bold leading-none text-rose-600 dark:text-rose-400">{attentionItems.length}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700/80 dark:text-rose-300/70">Due soon</div>
            </button>
            {myRejectedItems.length > 0 && (
              <button onClick={() => setActiveModule('agenda')} className="text-left rounded-xl px-3 py-1.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 hover:bg-rose-100 dark:hover:bg-rose-500/20 transition-colors">
                <div className="text-lg font-bold leading-none text-rose-700 dark:text-rose-300">{myRejectedItems.length}</div>
                <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700/80 dark:text-rose-300/70">Sent back</div>
              </button>
            )}
            <button onClick={() => setActiveModule('agenda')} className="text-left rounded-xl px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors">
              <div className="text-lg font-bold leading-none text-slate-600 dark:text-slate-300">{myDrafts}</div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">My drafts</div>
            </button>
          </div>
        </div>

        {myActionItems.length > 0 ? (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {(showAllActionItems ? myActionItems : myActionItems.slice(0, ACTION_PREVIEW_COUNT)).map(item => (
              <div key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 py-2.5">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg shrink-0 bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center">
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
                <div key={item.id} className="flex items-center gap-3 py-2.5">
                  <div className="w-9 h-9 rounded-lg shrink-0 bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 flex items-center justify-center">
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

      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-bold m-0 text-slate-800 dark:text-slate-100">Operations Dashboard</h2>
          <p className="text-slate-500 dark:text-slate-400 text-xs m-0">Live analytics across departments, workflows, and approval activity.</p>
        </div>
        <Button size="small" icon={<HistoryOutlined />} onClick={() => setActiveModule('reports')}>View Full History</Button>
      </div>

      {/* KPI cards — progressive tiles: coloured icon chip, big value, a % badge
          for ratio metrics, and a progress bar (click to drill into the module) */}
      <Row gutter={[16, 16]}>
        {loadingData
          ? Array.from({ length: kpis.length }).map((_, i) => (
              <Col key={`sk-${i}`} xs={12} sm={8} lg={6} xl={6}><KpiSkeleton /></Col>
            ))
          : kpis.map(k => {
          const clickable = !!k.module;
          const hasProgress = typeof k.progress === 'number';
          const fill = hasProgress ? Math.max(0, Math.min(100, k.progress as number)) : 100;
          return (
            <Col key={k.title} xs={12} sm={8} lg={6} xl={6}>
              <Card
                variant="borderless"
                onClick={clickable ? () => setActiveModule(k.module!) : undefined}
                className={`kpi-card h-full shadow-sm transition-all duration-300 ${clickable ? 'cursor-pointer hover:shadow-lg hover:-translate-y-0.5' : ''}`}
                styles={{ body: { padding: 16 } }}
              >
                <div className="flex items-start justify-between gap-2 mb-3">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0"
                    style={{ background: `${k.accent}1f`, color: k.accent }}
                  >
                    {k.icon}
                  </span>
                  {hasProgress && (
                    <span
                      className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded-full"
                      style={{ background: `${k.accent}14`, color: k.accent }}
                    >
                      {k.progress}%
                    </span>
                  )}
                </div>
                <div className="text-[26px] leading-8 font-extrabold text-slate-800 dark:text-slate-100">
                  <CountUp value={k.value} suffix={k.suffix} />
                </div>
                <div className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500 font-semibold mt-0.5 truncate">
                  {k.title}
                </div>
                <div className="mt-3 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800/80 overflow-hidden">
                  <div
                    className="kpi-bar h-full rounded-full"
                    style={hasProgress
                      ? { width: `${fill}%`, background: k.accent }
                      : { width: '100%', background: `linear-gradient(90deg, ${k.accent}, ${k.accent}00)`, opacity: 0.55 }}
                  />
                </div>
              </Card>
            </Col>
          );
        })}
      </Row>

      {/* Road tracking — where each agenda sits in its workflow pipeline */}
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
        extra={<Button size="small" type="link" onClick={() => setActiveModule('workflows')}>Open workflows →</Button>}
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
          <div className="text-slate-400 dark:text-slate-400 text-sm py-10 text-center">
            No workflows have been set up yet.
          </div>
        )}
      </Card>

      {/* Recent activity timeline + department × status */}
      <Row gutter={[20, 20]}>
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
            styles={{ body: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: 20 } }}
            loading={loadingAudit}
            extra={selectedCalDay
              ? <a onClick={() => setSelectedCalDay(null)}>‹ Recent</a>
              : <a onClick={() => setActiveModule('reports')}>View all</a>}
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
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 px-1">
              {Object.entries(STATUS_COLOR).map(([label, color]) => (
                <span key={label} className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} /> {label}
                </span>
              ))}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Needs attention + pending review queue */}
      <Row gutter={[20, 20]}>
        <Col xs={24} lg={12}>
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
        <Col xs={24} lg={12}>
          <Card
            title="Pending Review Queue"
            variant="borderless"
            className="shadow-sm h-full"
            extra={<span className="text-[11px] text-slate-400 dark:text-slate-500">Click a row to review</span>}
          >
            <Table
              columns={pendingColumns}
              dataSource={pendingItems}
              rowKey="id"
              size="small"
              showHeader={false}
              pagination={{ pageSize: 5, hideOnSinglePage: true }}
              locale={{ emptyText: 'No items pending review at this time.' }}
              onRow={(r) => ({ onClick: () => openAgenda(r.id), className: 'cursor-pointer' })}
            />
          </Card>
        </Col>
      </Row>
    </div>
  );
};
