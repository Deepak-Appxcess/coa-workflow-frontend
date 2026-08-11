"use client";

import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { Button, Tag, Empty, Timeline, Spin, Drawer, Modal, Input, Checkbox, App, Segmented, Calendar, Card, Popover, DatePicker, Tooltip } from 'antd';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import {
  ArrowLeftOutlined,
  CheckOutlined,
  FlagOutlined,
  EnvironmentOutlined,
  ClockCircleOutlined,
  SendOutlined,
  PlusCircleOutlined,
  FileTextOutlined,
  MessageOutlined,
  ExclamationCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  CalendarOutlined,
  FieldTimeOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  FileDoneOutlined,
  UserOutlined,
  ArrowRightOutlined,
  RollbackOutlined,
} from '@ant-design/icons';
import { 
  ReactFlow, 
  Background, 
  Controls, 
  MiniMap,
  MarkerType,
  applyNodeChanges,
  Edge as FlowEdge,
  Node as FlowNode,
  Handle,
  Position,
  NodeProps
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { can } from '../lib/rbac';
import { agendaBucketOf, bucketHint } from '../lib/agendaBuckets';
import { ACTION_COLOR, STATUS, actionPhrase, statusOf } from '../lib/status';
import { AgendaItem, ApprovalHistoryItem } from '../data/mockData';
import { agendaApi, scheduleApi, ApiSchedule, mergeApi, MergeIncludeMode } from '../lib/services';
import { agendaDetailAdapter } from '../lib/adapters';

interface Props {
  workflowId: string;
  onBack: () => void;
}

const statusTagColor = (status: string): string => {
  if (status === 'Under Review') return 'warning';
  if (status === 'Approved') return 'success';
  if (status === 'Rejected') return 'error';
  if (status === 'Published') return 'processing';
  return 'default';
};

type Stop = { key: string; label: string; finish?: boolean; id?: string };

type Journey = {
  reached: number;
  state: 'not-started' | 'in-progress' | 'published' | 'rejected';
};

const actionMeta = (action: string): { color: string; icon: React.ReactNode } => {
  switch (action) {
    case 'Approved':
    case 'Advanced': return { color: 'green', icon: <CheckCircleOutlined /> };
    case 'Published': return { color: 'blue', icon: <FlagOutlined /> };
    case 'Rejected': return { color: 'red', icon: <CloseCircleOutlined /> };
    case 'Changes Requested': return { color: 'orange', icon: <ExclamationCircleOutlined /> };
    case 'Submitted': return { color: 'blue', icon: <SendOutlined /> };
    case 'Created': return { color: 'gray', icon: <PlusCircleOutlined /> };
    case 'Commented': return { color: 'gray', icon: <MessageOutlined /> };
    default: return { color: 'gray', icon: <ClockCircleOutlined /> };
  }
};

const Chip: React.FC<{ icon?: React.ReactNode; tone?: string; children: React.ReactNode }> = ({ icon, tone, children }) => (
  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${tone ?? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
    {icon}{children}
  </span>
);

type AugmentedTrip = {
  item: AgendaItem;
  journey: Journey;
  lastActivityDate: string;
};

// --- Custom React Flow Nodes ---

type DeptStatusCounts = {
  approved: number;
  rejected: number;
  underReview: number;
  published: number;
  draft: number;
  total: number;
};

const DepartmentNode: React.FC<NodeProps & { data: any }> = ({ data }) => {
  const counts: DeptStatusCounts = data.statusCounts ?? { approved: 0, rejected: 0, underReview: 0, published: 0, draft: 0, total: 0 };
  const hasRejected = counts.rejected > 0;
  const hasReview = counts.underReview > 0;
  const totalStages: number = data.totalStages ?? 0;
  const currentStage: number = data.currentStage ?? 0;
  const pct = totalStages > 0 ? Math.round((currentStage / Math.max(1, totalStages - 1)) * 100) : 0;

  // Border / accent reflects the dominant status so a department is easy to find at a glance.
  const accent = !data.isActive
    ? 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 opacity-60 grayscale'
    : hasRejected
      ? 'bg-white dark:bg-slate-900 border-rose-400 shadow-[0_4px_20px_rgba(244,63,94,0.18)]'
      : hasReview
        ? 'bg-white dark:bg-slate-900 border-amber-400 shadow-[0_4px_20px_rgba(245,158,11,0.18)]'
        : 'bg-white dark:bg-slate-900 border-emerald-400 shadow-[0_4px_20px_rgba(16,185,129,0.18)]';

  const statusLabel = !data.isActive
    ? 'Awaiting Submission'
    : hasRejected
      ? 'Action Needed'
      : hasReview
        ? 'Under Review'
        : counts.published > 0 || counts.approved > 0
          ? 'On Track'
          : 'Pipeline Active';

  const iconTone = !data.isActive
    ? 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
    : hasRejected
      ? 'bg-rose-100 text-rose-600'
      : hasReview
        ? 'bg-amber-100 text-amber-600'
        : 'bg-emerald-100 text-emerald-600';

  const StatusPill: React.FC<{ icon: React.ReactNode; count: number; tone: string; title: string }> = ({ icon, count, tone, title }) => (
    count > 0 ? (
      <span title={title} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${tone}`}>
        {icon}{count}
      </span>
    ) : null
  );

  return (
    <div className={`w-[230px] p-4 rounded-xl border-2 backdrop-blur-sm transition-all !cursor-pointer hover:shadow-lg hover:-translate-y-0.5 ${accent}`}>
      <div className="flex items-center gap-3">
         <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0 ${iconTone}`}>
           <EnvironmentOutlined />
         </div>
         <div className="flex-1 min-w-0">
           <div className={`font-bold text-[12px] uppercase tracking-wide line-clamp-1 ${data.isActive ? 'text-slate-700 dark:text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
             {data.department.name}
           </div>
           <div className={`text-[10px] mt-0.5 font-medium flex items-center gap-1 ${
             !data.isActive ? 'text-slate-400 dark:text-slate-400' : hasRejected ? 'text-rose-500' : hasReview ? 'text-amber-600' : 'text-emerald-600'
           }`}>
             {data.isActive && (hasRejected ? <CloseCircleOutlined /> : hasReview ? <ClockCircleOutlined /> : <CheckCircleOutlined />)}
             {statusLabel}
           </div>
         </div>
      </div>

      {data.isActive && totalStages > 0 && (
        <>
          {/* Multi-color segmented progress bar */}
          <div className="mt-4 flex gap-1 items-center justify-between">
            {Array.from({ length: totalStages }).map((_, i) => {
              let colorClass = 'bg-slate-200 dark:bg-slate-700';
              if (i < currentStage) {
                colorClass = 'bg-gradient-to-r from-emerald-400 to-emerald-500';
              } else if (i === currentStage) {
                colorClass = hasRejected
                  ? 'bg-rose-500 animate-pulse shadow-[0_0_8px_rgba(244,63,94,0.6)]'
                  : hasReview
                    ? 'bg-amber-500 animate-pulse shadow-[0_0_8px_rgba(245,158,11,0.6)]'
                    : (counts.approved > 0 || counts.published > 0)
                      ? 'bg-emerald-500 animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.6)]'
                      : 'bg-slate-400 animate-pulse';
              }
              return (
                <div key={i} className={`h-2 flex-1 rounded-full transition-colors ${colorClass}`} />
              );
            })}
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
              Stage {Math.min(currentStage + 1, totalStages)}/{totalStages}
            </span>
            <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400">{pct}%</span>
          </div>

          {/* Status icons with counts */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <StatusPill icon={<CheckCircleOutlined />} count={counts.approved} tone="bg-emerald-50 text-emerald-600" title="Approved" />
            <StatusPill icon={<CloseCircleOutlined />} count={counts.rejected} tone="bg-rose-50 text-rose-600" title="Rejected" />
            <StatusPill icon={<ClockCircleOutlined />} count={counts.underReview} tone="bg-amber-50 text-amber-700" title="Under Review" />
            <StatusPill icon={<FlagOutlined />} count={counts.published} tone="bg-blue-50 text-blue-600" title="Published" />
            <StatusPill icon={<FileTextOutlined />} count={counts.draft} tone="bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400" title="Draft" />
          </div>
        </>
      )}

      <Handle type="source" position={Position.Right} className={`w-2 h-2 !border-none ${
        !data.isActive ? '!bg-slate-300' : hasRejected ? '!bg-rose-500' : hasReview ? '!bg-amber-500' : '!bg-emerald-500'
      }`} />
    </div>
  );
};

type ProgressNodeData = {
  label: string;
  finish?: boolean;
  trips: AugmentedTrip[];
  onAgendaClick: (item: AgendaItem) => void;
  getTimeAgo: (d: string) => string;
  onMergeStage?: (label: string, trips: AugmentedTrip[]) => void;
};

const ProgressStageNode: React.FC<NodeProps & { data: ProgressNodeData }> = ({ data, isConnectable }) => {
  const hasRejected = data.trips.some(t => t.journey.state === 'rejected' || t.item.status === 'Rejected');
  const hasReview = data.trips.some(t => t.item.status === 'Under Review');
  // Connection point (wire) color reflects the state of items sitting at this stage.
  const handleColor = data.trips.length === 0
    ? '!bg-slate-300'
    : hasRejected ? '!bg-rose-500' : hasReview ? '!bg-amber-500' : '!bg-emerald-500';
  const todayStr = new Date().toISOString().slice(0, 10);
  const isOverdue = (t: AugmentedTrip) =>
    !!t.item.dueDate && t.item.dueDate < todayStr && t.item.status !== 'Published' && t.item.status !== 'Rejected';
  return (
    <div className="w-[340px] flex flex-col items-center select-none font-sans relative">
      <div className="flex flex-col justify-end w-full px-6 pb-6 pt-10">
         {data.trips.map((trip, idx) => (
           <div
             key={trip.item.id}
             onClick={(e) => { e.stopPropagation(); data.onAgendaClick(trip.item); }}
             style={{ zIndex: idx }}
             className={`group relative flex flex-col bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-[0_4px_15px_rgba(0,0,0,0.05)] hover:shadow-[0_15px_30px_rgba(99,102,241,0.25)] hover:border-indigo-400 cursor-pointer transition-all duration-300 nodrag ${
               idx > 0 ? '-mt-14' : ''
             } hover:-translate-y-8 hover:scale-[1.02] hover:!z-[999]`}
           >
             {idx === data.trips.length - 1 && (
               <div className="absolute -bottom-6 left-1/2 w-[2px] h-6 transition-colors z-[0] bg-slate-300 group-hover:bg-indigo-400/60" />
             )}

             <div className="text-[10px] font-bold uppercase truncate mb-1 tracking-wider text-indigo-600">
               {trip.item.departmentName}
             </div>
             <div className="text-sm font-semibold line-clamp-2 leading-snug mb-2 text-slate-800 dark:text-slate-100">
               {trip.item.title}
             </div>

             <div className="flex items-center gap-2 mb-2 text-[10px] flex-wrap">
               <span className="text-slate-400 dark:text-slate-400 inline-flex items-center gap-1">
                 <UserOutlined /> {(trip.item.createdBy || '—').split(' ')[0]}
               </span>
               {trip.item.dueDate && (
                 <span className={`inline-flex items-center gap-1 ${isOverdue(trip) ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-400 dark:text-slate-400'}`}>
                   <CalendarOutlined /> {isOverdue(trip) ? `Overdue · ${trip.item.dueDate}` : `Due ${trip.item.dueDate}`}
                 </span>
               )}
             </div>

             <div className="flex items-center justify-between mt-auto">
                 <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <ClockCircleOutlined className="text-indigo-500" /> {data.getTimeAgo(trip.lastActivityDate)}
                 </div>
                 {trip.journey.state === 'rejected' ? (
                    <Tag icon={<RollbackOutlined />} color="error" className="!m-0 !text-[9px] border-none bg-rose-50 text-rose-600">Sent back to {data.label}</Tag>
                 ) : trip.item.status === 'Under Review' ? (
                    <Tag color="warning" className="!m-0 !text-[9px] border-none bg-amber-50 text-amber-700">Review</Tag>
                 ) : (
                    <Tag color="default" className="!m-0 !text-[9px] border-none bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">{trip.item.status}</Tag>
                 )}
             </div>
           </div>
         ))}
      </div>

      <div className="relative z-20 flex flex-col items-center shrink-0 !cursor-pointer group/circle">
        <div className="relative w-16 h-16">
          <Handle type="target" position={Position.Left} className={`!w-2 !h-2 !border-none ${handleColor}`} isConnectable={isConnectable} />

          <div className={`w-16 h-16 rounded-full flex items-center justify-center border-4 transition-all duration-300 absolute inset-0 group-hover/circle:scale-[1.18] ${
             data.trips.length > 0 
              ? 'bg-indigo-600 border-indigo-200 shadow-[0_8px_20px_rgba(99,102,241,0.4)] scale-110' 
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-400'
          }`}>
            {data.finish ? (
              <FlagOutlined className={`text-2xl ${data.trips.length > 0 ? 'text-white' : ''}`} />
            ) : data.trips.length > 0 ? (
              <EnvironmentOutlined className="text-2xl text-white drop-shadow-md" />
            ) : (
              <CheckOutlined className="text-2xl" />
            )}
          </div>

          <Handle type="source" position={Position.Right} className={`!w-2 !h-2 !border-none ${handleColor}`} isConnectable={isConnectable} />
        </div>
        
        <div className={`mt-4 text-center w-[200px] ${data.trips.length > 0 ? 'text-indigo-700 font-bold' : 'text-slate-500 dark:text-slate-400'}`}>
          <div className="text-sm tracking-wide bg-white/70 dark:bg-slate-900/70 backdrop-blur-sm rounded-md px-2 py-1 inline-block">{data.label}</div>
          <div className="text-[11px] opacity-70 mt-0.5 font-medium">
            {data.trips.length} agenda{data.trips.length === 1 ? '' : 's'}
          </div>
          {data.trips.length >= 2 && data.onMergeStage && (
            <button
              onClick={(e) => { e.stopPropagation(); data.onMergeStage!(data.label, data.trips); }}
              className="nodrag mt-2 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold px-3 py-1.5 shadow-md transition-colors cursor-pointer"
            >
              <FileDoneOutlined /> Merge {data.trips.length} into one
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const nodeTypes = {
  progressStageNode: ProgressStageNode,
  departmentNode: DepartmentNode,
};

export const WorkflowProgressView: React.FC<Props> = ({ workflowId, onBack }) => {
  const { workflows, agendaItems, departments, setActiveModule, setSelectedAgendaIdForReview, theme, refreshData } = useApp();
  const { user, permissions } = useAuth();
  const { message } = App.useApp();
  const isDark = theme === 'dark';
  const workflow = workflows.find(w => w.id === workflowId);

  // Build the department lanes shown on the track.
  //
  // This used to end in "if nothing is authorized, show ALL departments" — twice.
  // Whether you hit that fallback depended on whether the workflow happened to
  // have a department scope and whether the stage assignments resolved, so the
  // same screen showed the whole organisation on one load and a handful of lanes
  // on the next. There is no all-departments fallback any more: the lane set is
  // the union of three explicit sources, then narrowed to the viewer's scope.
  //
  //  1. The workflow's own Department Scope, if it declares one.
  //  2. Departments named by any of its stages.
  //  3. Departments with an agenda in this workflow that the viewer can see —
  //     `agendaItems` is RBAC-scoped by the server, so this is already role-correct
  //     and in-flight work is never hidden from someone entitled to it.
  const flowDepartments = useMemo(() => {
    if (!workflow) return [];

    const scopeIds = ((workflow.departmentIds && workflow.departmentIds.length)
      ? workflow.departmentIds
      : (workflow.departmentId ? [workflow.departmentId] : [])).map(String);

    const stageIds = new Set<string>();
    workflow.stages.forEach(s =>
      (s.assignedDepartments || []).forEach(d => { if (d.departmentId) stageIds.add(String(d.departmentId)); })
    );

    const activeIds = new Set(
      agendaItems
        .filter(a => String(a.workflowId) === String(workflowId))
        .map(a => String(a.departmentId))
    );

    const lane = new Set<string>([...scopeIds, ...stageIds, ...activeIds]);

    // An unscoped workflow with no stage assignments and no work in it yet: show
    // the viewer's own lane so they can start, rather than every lane in the city.
    const own = permissions?.department_id == null ? null : String(permissions.department_id);
    if (lane.size === 0 && own) lane.add(own);

    let result = departments.filter(d => lane.has(String(d.id)));

    // Readers who don't have org-wide scope see only their own lane plus lanes
    // where they can actually see work. Keeps the track consistent with every
    // other number on screen.
    if (permissions && permissions.data_scope !== 'all') {
      const narrowed = result.filter(d => activeIds.has(String(d.id)) || (own && String(d.id) === own));
      if (narrowed.length) result = narrowed;
    }

    // Declared scope first, in the order it was configured; everything else after.
    const scopeOrder = new Map(scopeIds.map((id, i) => [id, i]));
    return [...result].sort((a, b) => {
      const ai = scopeOrder.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER;
      const bi = scopeOrder.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER;
      return ai - bi;
    });
  }, [workflow, departments, agendaItems, workflowId, permissions]);

  const [detailsById, setDetailsById] = useState<Record<string, AgendaItem>>({});
  const [schedules, setSchedules] = useState<ApiSchedule[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [selectedAgenda, setSelectedAgenda] = useState<AgendaItem | null>(null);
  const [deptDetail, setDeptDetail] = useState<any | null>(null);
  const [stageDetail, setStageDetail] = useState<ProgressNodeData | null>(null);

  const onNodeClick = useCallback((_: React.MouseEvent, node: FlowNode) => {
    if (node.type === 'departmentNode') setDeptDetail(node.data);
    else if (node.type === 'progressStageNode') setStageDetail(node.data as unknown as ProgressNodeData);
  }, []);

  // Merge-at-stage state
  const [mergeTrips, setMergeTrips] = useState<AugmentedTrip[] | null>(null);
  const [mergeStageLabel, setMergeStageLabel] = useState('');
  const [mergeTitle, setMergeTitle] = useState('');
  const [mergeSelected, setMergeSelected] = useState<string[]>([]);
  const [merging, setMerging] = useState(false);

  // Compiling a master agenda from the stage is the merge module's work, and the
  // API now refuses it without `merge.manage`. The button was on the track for
  // everyone who could watch a workflow — including roles with no merge module at
  // all, who ended up at a 403 (and, before that, could quietly compile one).
  const mayMerge = can(permissions, 'merge.manage');

  const openMerge = useCallback((label: string, trips: AugmentedTrip[]) => {
    setMergeStageLabel(label);
    setMergeTitle(`${label} — Merged Agenda`);
    setMergeSelected(trips.map(t => t.item.id));
    setMergeTrips(trips);
  }, []);

  const runMerge = useCallback(async (submitAfter: boolean) => {
    if (!mergeTrips) return;
    const chosen = mergeTrips.filter(t => mergeSelected.includes(t.item.id));
    if (chosen.length < 2) { message.warning('Select at least 2 agendas to merge'); return; }
    if (!mergeTitle.trim()) { message.warning('Enter a title for the merged agenda'); return; }
    setMerging(true);
    try {
      const created = await mergeApi.create({
        title: mergeTitle.trim(),
        items: chosen.map((t, i) => ({
          agenda_item_id: Number(t.item.id),
          include_mode: 'Content' as MergeIncludeMode,
          position: i,
        })),
      });
      if (submitAfter) {
        await mergeApi.submit(created.id);
        // Advance the merged agenda items off this stage so the track reflects the move
        // (they've been rolled into the merged agenda that now carries forward).
        await Promise.all(chosen.map(t =>
          agendaApi.approve(Number(t.item.id), `Merged into "${mergeTitle.trim()}"`).catch(() => null)
        ));
        await refreshData();
      }
      // Hide the merged items from the track so the merge option doesn't reappear.
      setMergedIds(prev => new Set([...prev, ...chosen.map(t => t.item.id)]));
      message.success(submitAfter ? 'Merged and passed to the next stage' : 'Merged agenda created as draft');
      setMergeTrips(null);
      if (!submitAfter) setActiveModule('merge');
    } catch (e: any) {
      message.error(e?.message || 'Could not merge these agendas');
    } finally {
      setMerging(false);
    }
  }, [mergeTrips, mergeSelected, mergeTitle, message, setActiveModule, refreshData]);

  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [edges, setEdges] = useState<FlowEdge[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const flowWrapRef = useRef<HTMLDivElement>(null);

  // Use the native Fullscreen API so the canvas truly fills the screen, regardless of
  // any transformed ancestor (which would break a plain `position: fixed` overlay).
  const toggleFullscreen = useCallback(() => {
    const el = flowWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  // Sync state with the browser (also covers exiting via the Esc key).
  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === flowWrapRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const { internalStages, commonStages } = useMemo(() => {
    if (!workflow) return { internalStages: [], commonStages: [] };
    const internals: Stop[] = [];
    const commons: Stop[] = [];
    // Department-owned stages (Draft, Department Review, …) get their own per-department lane;
    // everything else (Review by City Clerk, Approval by City Manager, Publish …) is a shared stage.
    workflow.stages.forEach(s => {
      const lower = s.name.toLowerCase();
      if (lower.includes('draft') || lower.includes('department') || lower.includes('dept')) {
        internals.push({ key: `stage-${s.id}`, label: s.name, id: s.id });
      } else {
        commons.push({ key: `stage-${s.id}`, label: s.name, id: s.id });
      }
    });
    return { internalStages: internals, commonStages: commons };
  }, [workflow]);

  // The shared track, ending in a "finish" node. If the workflow already ends with a
  // publish stage (e.g. "Publish to Website"), use it as the finish instead of adding a duplicate.
  const commonTrack = useMemo<Stop[]>(() => {
    if (commonStages.length === 0) return [{ key: 'published', label: 'Published', finish: true }];
    const last = commonStages[commonStages.length - 1];
    if (/publish/i.test(last.label)) {
      return commonStages.map((s, i) => (i === commonStages.length - 1 ? { ...s, finish: true } : s));
    }
    return [...commonStages, { key: 'published', label: 'Published', finish: true }];
  }, [commonStages]);

  const stops = useMemo<Stop[]>(() => {
    return [...internalStages, ...commonTrack];
  }, [internalStages, commonTrack]);

  const { stageIndexById, stageIndexByName } = useMemo(() => ({
    stageIndexById: new Map(stops.map((s, i) => [s.id, i])),
    stageIndexByName: new Map(stops.map((s, i) => [s.label, i])),
  }), [stops]);

  const lastIndex = stops.length - 1;

  // null = live (current state); a date = "how the workflow looked on that day".
  const [asOfDate, setAsOfDate] = useState<Dayjs | null>(null);
  // Agendas already rolled into a merged agenda — hidden from the track so the
  // merge option doesn't reappear for them.
  const [mergedIds, setMergedIds] = useState<Set<string>>(new Set());

  const historyOf = useCallback((id: string): ApprovalHistoryItem[] =>
    detailsById[id]?.history ?? agendaItems.find(a => a.id === id)?.history ?? [], [detailsById, agendaItems]);

  const journeyOf = React.useCallback((item: AgendaItem): Journey => {
    if (item.status === 'Published') return { reached: lastIndex, state: 'published' };

    let idx = item.currentStageId != null ? stageIndexById.get(item.currentStageId) : undefined;
    if (idx === undefined) idx = stageIndexByName.get(item.currentStage);
    if (idx === undefined) idx = item.status === 'Draft' ? 0 : 0; // fall back to first stage

    if (item.status === 'Draft') return { reached: idx, state: 'not-started' };
    // A rejected agenda is sent BACK to the previous stage so it can be fixed and re-submitted.
    if (item.status === 'Rejected') return { reached: Math.max(0, idx - 1), state: 'rejected' };
    const started = item.status === 'Under Review' || item.status === 'Approved';
    return { reached: idx, state: started ? 'in-progress' : 'not-started' };
  }, [stageIndexById, stageIndexByName, lastIndex]);

  // Reconstruct where an agenda stood as of a given day by replaying its history.
  const journeyAsOf = useCallback((item: AgendaItem, cutoffMs: number): Journey | null => {
    const hist = historyOf(item.id);
    const created = hist.find(h => /created/i.test(h.action));
    const createdMs = new Date(created ? created.date : item.createdAt).getTime();
    if (!isNaN(createdMs) && createdMs > cutoffMs) return null; // didn't exist yet on that day
    const past = hist.filter(h => { const t = new Date(h.date).getTime(); return !isNaN(t) && t <= cutoffMs; });
    const act = (h: ApprovalHistoryItem) => String(h.action);
    if (past.some(h => act(h) === 'Published')) return { reached: lastIndex, state: 'published' };
    const advances = past.filter(h => act(h) === 'Approved' || act(h) === 'Advanced').length;
    const reached = Math.min(Math.max(0, advances), lastIndex);
    const decisions = past.filter(h => ['Approved', 'Advanced', 'Rejected', 'Changes Requested', 'Submitted'].includes(act(h)));
    const last = decisions[decisions.length - 1];
    if (last && act(last) === 'Rejected') return { reached: Math.max(0, reached - 1), state: 'rejected' };
    if (decisions.length > 0) return { reached, state: 'in-progress' };
    return { reached: 0, state: 'not-started' };
  }, [historyOf, lastIndex]);

  const activeTrips = useMemo(() => {
    const cutoffMs = asOfDate ? asOfDate.endOf('day').valueOf() : null;
    return agendaItems
      // Compared as strings, like every other workflow-id check in the codebase:
      // the ids arrive from the API as numbers and are stringified by the
      // adapters, and a strict compare here silently empties the whole tracker.
      .filter(a => String(a.workflowId) === String(workflowId) && !mergedIds.has(a.id))
      .map(a => ({ item: a, journey: cutoffMs != null ? journeyAsOf(a, cutoffMs) : journeyOf(a), isDisabled: false }))
      .filter((t): t is { item: AgendaItem; journey: Journey; isDisabled: boolean } => t.journey !== null);
  }, [agendaItems, workflowId, journeyOf, journeyAsOf, asOfDate, mergedIds]);

  const [progressView, setProgressView] = useState<'flow' | 'calendar'>('flow');

  // ---- Calendar view state ------------------------------------------------ //
  // The old calendar was a bare month grid: no month navigation of its own, no way
  // to see a day's full list, no filtering, and unreadable on a narrow screen. It
  // now has an explicit month header, a day panel, a status filter, and a Schedule
  // (list) mode that is the automatic choice on small screens.
  const [calMonth, setCalMonth] = useState<Dayjs>(() => dayjs());
  const [calDay, setCalDay] = useState<string | null>(null);
  const [calMode, setCalMode] = useState<'month' | 'schedule'>('month');
  const [calStatusFilter, setCalStatusFilter] = useState<string>('All');

  // At-a-glance pipeline health for the summary bar.
  //
  // Bucketed the same way the agenda board buckets its columns, so a Creator whose
  // item has cleared their stage sees it counted under Approved in both places
  // rather than one screen contradicting the other.
  const bucketCtx = useMemo(
    () => ({ workflows, user, permissions }),
    [workflows, user, permissions]
  );

  // Drafts never reach this tracker: a workflow is attached on submit, so an
  // unsubmitted agenda has no workflow id and cannot be counted among its items.
  // Counting them here as "waiting to enter this pipeline" is the only reading of
  // Draft that can ever be non-zero — the alternative is a chip permanently at 0.
  const draftsAwaitingSubmission = useMemo(() => {
    const lanes = new Set(flowDepartments.map(d => String(d.id)));
    return agendaItems.filter(
      a => a.status === 'Draft' && !a.workflowId && lanes.has(String(a.departmentId))
    );
  }, [agendaItems, flowDepartments]);

  const statusSummary = useMemo(() => {
    const c: Record<string, number> = { 'Under Review': 0, Approved: 0, Rejected: 0, Published: 0, Draft: 0 };
    activeTrips.forEach(t => {
      const bucket = agendaBucketOf(t.item, bucketCtx);
      c[bucket] = (c[bucket] ?? 0) + 1;
    });
    c.Draft += draftsAwaitingSubmission.length;
    return c;
  }, [activeTrips, bucketCtx, draftsAwaitingSubmission]);

  // Clicking a counter opens what it counted; clicking it again closes. A number
  // you cannot open is just decoration — and the one question it provokes is
  // always "which ones?".
  const [statusFocus, setStatusFocus] = useState<string | null>(null);

  const focusedItems = useMemo(() => {
    if (!statusFocus) return [];
    const found = activeTrips
      .filter(t => agendaBucketOf(t.item, bucketCtx) === statusFocus)
      .map(t => t.item);
    if (statusFocus === 'Draft') found.push(...draftsAwaitingSubmission);
    // A draft carrying a workflow id could arrive down both paths.
    return [...new Map(found.map(i => [i.id, i])).values()];
  }, [statusFocus, activeTrips, bucketCtx, draftsAwaitingSubmission]);

  // Status hues come from the shared descriptor table, so the calendar agrees with
  // the dashboard tiles and History (it used to have its own map where Approved and
  // Published were near-identical greens).
  const STATUS_DOT: Record<string, string> = Object.fromEntries(
    Object.entries(STATUS).map(([name, d]) => [name, d.color])
  );
  // Each agenda appears on the calendar on BOTH its target meeting date (dueDate)
  // and its created date, so nothing is hidden when a due date isn't set.
  const agendasByDay = useMemo(() => {
    const map: Record<string, { item: AgendaItem; kind: 'meeting' | 'created' }[]> = {};
    activeTrips.forEach(t => {
      const due = (t.item.dueDate || '').slice(0, 10);
      const created = (t.item.createdAtIso || '').slice(0, 10);
      if (due) (map[due] ||= []).push({ item: t.item, kind: 'meeting' });
      if (created && created !== due) (map[created] ||= []).push({ item: t.item, kind: 'created' });
    });
    return map;
  }, [activeTrips]);

  // All of this workflow's agendas grouped by meeting date + created date,
  // independent of time-travel — used by the "selected day" panel under the week strip.
  const workflowAgendasByDay = useMemo(() => {
    const map: Record<string, { item: AgendaItem; kind: 'meeting' | 'created' }[]> = {};
    agendaItems
      // Compared as strings, like every other workflow-id check in the codebase:
      // the ids arrive from the API as numbers and are stringified by the
      // adapters, and a strict compare here silently empties the whole tracker.
      .filter(a => String(a.workflowId) === String(workflowId) && !mergedIds.has(a.id))
      .forEach(item => {
        const due = (item.dueDate || '').slice(0, 10);
        const created = (item.createdAtIso || '').slice(0, 10);
        if (due) (map[due] ||= []).push({ item, kind: 'meeting' });
        if (created && created !== due) (map[created] ||= []).push({ item, kind: 'created' });
      });
    return map;
  }, [agendaItems, workflowId, mergedIds]);

  // The 7-day strip for quick "as of" day selection (week of the selected/today).
  const weekDays = useMemo(() => {
    const start = (asOfDate ?? dayjs()).startOf('week');
    return Array.from({ length: 7 }, (_, i) => start.add(i, 'day'));
  }, [asOfDate]);

  // ---- Calendar derivations ----------------------------------------------- //
  /** Entries for a day, after the status filter. */
  const calEntriesFor = useCallback(
    (key: string) => {
      const all = agendasByDay[key] || [];
      return calStatusFilter === 'All' ? all : all.filter(e => e.item.status === calStatusFilter);
    },
    [agendasByDay, calStatusFilter]
  );

  /** Every dated entry in the shown month, oldest first — powers Schedule mode. */
  const calMonthEntries = useMemo(() => {
    const prefix = calMonth.format('YYYY-MM');
    return Object.keys(agendasByDay)
      .filter(k => k.startsWith(prefix))
      .sort()
      .map(key => ({ key, entries: calEntriesFor(key) }))
      .filter(g => g.entries.length > 0);
  }, [agendasByDay, calMonth, calEntriesFor]);

  /** Status counts across the shown month, for the header chips. */
  const calMonthCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const prefix = calMonth.format('YYYY-MM');
    Object.entries(agendasByDay).forEach(([key, entries]) => {
      if (!key.startsWith(prefix)) return;
      entries.forEach(e => {
        if (e.kind !== 'meeting') return; // count each agenda once, on its meeting date
        counts[e.item.status] = (counts[e.item.status] || 0) + 1;
      });
    });
    return counts;
  }, [agendasByDay, calMonth]);

  // ---- What actually happened in this workflow, by day ---------------------- //
  //
  // The calendar used to plot only where an agenda was *scheduled* — its meeting
  // date and its created date. The question people bring to a workflow's calendar
  // is the other one: what happened, when, and who did it. These are the decisions
  // themselves — approved, rejected, published — pulled from each agenda's history
  // and grouped by the day they were taken.
  const workflowEventsByDay = useMemo(() => {
    const map: Record<string, { item: AgendaItem; entry: ApprovalHistoryItem; at: number }[]> = {};
    activeTrips.forEach(t => {
      historyOf(t.item.id).forEach(entry => {
        // `date` is already display-formatted by the adapter, so it is parsed
        // rather than sliced.
        const at = new Date(entry.date).getTime();
        if (Number.isNaN(at)) return;
        (map[dayjs(at).format('YYYY-MM-DD')] ||= []).push({ item: t.item, entry, at });
      });
    });
    Object.values(map).forEach(list => list.sort((a, b) => a.at - b.at));
    return map;
  }, [activeTrips, historyOf]);

  const eventsFor = useCallback(
    (day: string) => workflowEventsByDay[day] || [],
    [workflowEventsByDay]
  );

  const calMonthTotal = useMemo(
    () => Object.values(calMonthCounts).reduce((a, b) => a + b, 0),
    [calMonthCounts]
  );

  const tripIds = activeTrips.map(t => t.item.id).join(',');
  useEffect(() => {
    if (!tripIds) { setDetailsById({}); return; }
    let active = true;
    (async () => {
      setLoadingLogs(true);
      try {
        const ids = tripIds.split(',');
        const [details, sched] = await Promise.all([
          Promise.all(ids.map(id => agendaApi.get(Number(id)).then(agendaDetailAdapter).catch(() => null))),
          scheduleApi.list().then(r => r.items).catch(() => [] as ApiSchedule[]),
        ]);
        if (!active) return;
        const map: Record<string, AgendaItem> = {};
        details.forEach(d => { if (d) map[d.id] = d; });
        setDetailsById(map);
        setSchedules(sched);
      } finally {
        if (active) setLoadingLogs(false);
      }
    })();
    return () => { active = false; };
  }, [tripIds]);

  const getTimeAgo = useCallback((dateStr: string) => {
     if (!dateStr) return 'Unknown';
     const date = new Date(dateStr);
     if (isNaN(date.getTime())) return dateStr;
     const diffInMins = Math.floor((new Date().getTime() - date.getTime()) / 60000);
     if (diffInMins < 60) return `${Math.max(1, diffInMins)} mins ago`;
     const diffInHours = Math.floor(diffInMins / 60);
     if (diffInHours < 24) return `${diffInHours} hours ago`;
     return `${Math.floor(diffInHours / 24)} days ago`;
  }, []);

  useEffect(() => {
    if (stops.length === 0 || flowDepartments.length === 0) return;

    const HORIZONTAL_SPACING = 450;
    const VERTICAL_SPACING = 250;

    const internalTrips = new Map<string, Map<number, AugmentedTrip[]>>();
    flowDepartments.forEach(d => {
       const m = new Map();
       internalStages.forEach((_, i) => m.set(i, []));
       internalTrips.set(d.id, m);
    });

    const commonTrips = new Map<number, AugmentedTrip[]>();
    commonTrack.forEach((_, i) => commonTrips.set(internalStages.length + i, []));

    const deptActiveMap = new Map<string, number>();
    const deptStatusMap = new Map<string, DeptStatusCounts>();
    const deptReached = new Map<string, number[]>();   // reached-index list per dept (for edge throughput)
    const allReached: number[] = [];                    // reached-index list across all depts

    activeTrips.forEach(t => {
      const reached = t.journey.reached;
      (deptReached.get(t.item.departmentId) ?? deptReached.set(t.item.departmentId, []).get(t.item.departmentId)!).push(reached);
      allReached.push(reached);

      const hist = historyOf(t.item.id);
      const lastActivityDate = hist[hist.length - 1]?.date || t.item.createdAt;
      const tripWithDate = { ...t, lastActivityDate };

      if (reached < internalStages.length) {
        internalTrips.get(t.item.departmentId)?.get(reached)?.push(tripWithDate);
      } else {
        commonTrips.get(reached)?.push(tripWithDate);
      }

      const currentMax = deptActiveMap.get(t.item.departmentId) ?? -1;
      if (reached > currentMax) {
        deptActiveMap.set(t.item.departmentId, reached);
      }

      const counts = deptStatusMap.get(t.item.departmentId)
        ?? { approved: 0, rejected: 0, underReview: 0, published: 0, draft: 0, total: 0 };
      counts.total++;
      if (t.item.status === 'Approved') counts.approved++;
      else if (t.item.status === 'Rejected') counts.rejected++;
      else if (t.item.status === 'Under Review') counts.underReview++;
      else if (t.item.status === 'Published') counts.published++;
      else if (t.item.status === 'Draft') counts.draft++;
      deptStatusMap.set(t.item.departmentId, counts);
    });

    const flowNodes: FlowNode[] = [];
    const flowEdges: FlowEdge[] = [];

    const INACTIVE_EDGE = '#e2e8f0';
    // Pick an edge color from a department's dominant status (matches the node accents).
    const statusColor = (c?: DeptStatusCounts): string => {
      if (!c) return '#94a3b8';           // slate – not yet in review
      if (c.rejected > 0) return '#f43f5e';   // rose  – rejected / action needed
      if (c.underReview > 0) return '#f59e0b'; // amber – under review
      if (c.approved > 0 || c.published > 0) return '#10b981'; // emerald – approved / published
      return '#94a3b8';                    // slate – draft / not yet in review
    };
    const PASSED_EDGE = '#10b981'; // emerald – transition already cleared / approved
    // Color an edge segment like the node progress bar:
    //  • not reached yet            → grey
    //  • already passed (approved)  → green
    //  • current frontier           → live status color (red rejected / amber review / blue in-progress)
    const segmentColor = (reached: number, targetIdx: number, c?: DeptStatusCounts): string => {
      if (reached < targetIdx) return INACTIVE_EDGE;
      if (reached > targetIdx) return PASSED_EDGE;
      return statusColor(c);
    };
    // A small count pill on the edge showing how many agendas have reached the target node.
    const flowCount = (reachedList: number[], targetIdx: number): number =>
      reachedList.filter(r => r >= targetIdx).length;
    const countLabel = (count: number, color: string) => count > 0 ? {
      label: `${count}`,
      labelShowBg: true,
      labelStyle: { fill: '#ffffff', fontSize: 10, fontWeight: 700 },
      labelBgStyle: { fill: color },
      labelBgPadding: [6, 2] as [number, number],
      labelBgBorderRadius: 8,
    } : {};

    // Aggregate color for the shared (common) stages, across every active department.
    const aggregateActive = flowDepartments
      .filter(d => deptActiveMap.has(d.id))
      .map(d => deptStatusMap.get(d.id));
    const commonActiveColor = aggregateActive.some(c => (c?.rejected ?? 0) > 0) ? '#f43f5e'
      : aggregateActive.some(c => (c?.underReview ?? 0) > 0) ? '#f59e0b'
      : aggregateActive.some(c => (c?.approved ?? 0) > 0 || (c?.published ?? 0) > 0) ? '#10b981'
      : '#94a3b8';

    const centerStartY = (Math.max(0, flowDepartments.length - 1) * VERTICAL_SPACING) / 2;

    flowDepartments.forEach((dept, deptIdx) => {
      const isActive = deptActiveMap.has(dept.id);
      const startY = deptIdx * VERTICAL_SPACING;
      
      flowNodes.push({
        id: `dept-${dept.id}`,
        type: 'departmentNode',
        position: { x: 0, y: startY },
        data: { department: dept, isActive, totalStages: stops.length, currentStage: deptActiveMap.get(dept.id), statusCounts: deptStatusMap.get(dept.id) },
        draggable: true,
        selectable: false,
      });

      let lastNodeId = `dept-${dept.id}`;
      
      internalStages.forEach((stage, stageIdx) => {
         const nodeId = `internal-${dept.id}-${stage.key}`;
         const trips = internalTrips.get(dept.id)?.get(stageIdx) || [];
         flowNodes.push({
           id: nodeId,
           type: 'progressStageNode',
           position: { x: (stageIdx + 1) * HORIZONTAL_SPACING, y: startY - 100 }, 
           // Merge is only offered on the stage immediately before Publish.
           data: { label: stage.label, finish: false, trips, onAgendaClick: setSelectedAgenda, getTimeAgo, onMergeStage: mayMerge && stageIdx === lastIndex - 1 ? openMerge : undefined },
           className: 'progress-stage-node',
           draggable: true,
           selectable: false,
         });

         const reached = deptActiveMap.get(dept.id) ?? -1;
         const isEdgeActive = isActive && reached >= stageIdx;
         const edgeColor = segmentColor(reached, stageIdx, deptStatusMap.get(dept.id));
         const passed = flowCount(deptReached.get(dept.id) ?? [], stageIdx);
         flowEdges.push({
           id: `e-${lastNodeId}-${nodeId}`,
           source: lastNodeId,
           target: nodeId,
           animated: isEdgeActive,
           style: { stroke: edgeColor, strokeWidth: isEdgeActive ? 4 : 2, strokeDasharray: isEdgeActive ? '6 4' : undefined },
           markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor },
           ...countLabel(passed, edgeColor),
         });
         lastNodeId = nodeId;
      });

      // Connect the department (or its last internal stage) into the shared track.
      const firstCommonId = `common-${commonTrack[0].key}`;
      const reached = deptActiveMap.get(dept.id) ?? -1;
      const hasPassedInternal = isActive && reached >= internalStages.length;
      const commonEdgeColor = segmentColor(reached, internalStages.length, deptStatusMap.get(dept.id));
      const passedToCommon = flowCount(deptReached.get(dept.id) ?? [], internalStages.length);
      flowEdges.push({
         id: `e-${lastNodeId}-${firstCommonId}`,
         source: lastNodeId,
         target: firstCommonId,
         animated: hasPassedInternal,
         style: { stroke: commonEdgeColor, strokeWidth: hasPassedInternal ? 4 : 2, strokeDasharray: hasPassedInternal ? '6 4' : undefined },
         markerEnd: { type: MarkerType.ArrowClosed, color: commonEdgeColor },
         ...countLabel(passedToCommon, commonEdgeColor),
      });
    });

    const commonStartX = (internalStages.length + 1) * HORIZONTAL_SPACING;

    let lastCommonId = ``;
    commonTrack.forEach((stage, idx) => {
       const globalStageIdx = internalStages.length + idx;
       const nodeId = `common-${stage.key}`;
       const trips = commonTrips.get(globalStageIdx) || [];
       
       flowNodes.push({
         id: nodeId,
         type: 'progressStageNode',
         position: { x: commonStartX + idx * HORIZONTAL_SPACING, y: centerStartY - 100 }, 
         // Merge is only offered on the stage immediately before Publish.
         data: { label: stage.label, finish: stage.finish, trips, onAgendaClick: setSelectedAgenda, getTimeAgo, onMergeStage: mayMerge && globalStageIdx === lastIndex - 1 ? openMerge : undefined },
         className: 'progress-stage-node',
         draggable: true,
         selectable: false,
       });

       if (idx > 0) {
         const reachedVals = Array.from(deptActiveMap.values());
         const hasPassed = reachedVals.some(max => max >= globalStageIdx);
         const allPast = hasPassed && reachedVals.every(max => max > globalStageIdx);
         const cColor = !hasPassed ? INACTIVE_EDGE : allPast ? PASSED_EDGE : commonActiveColor;
         const passedCommon = flowCount(allReached, globalStageIdx);
         flowEdges.push({
           id: `e-${lastCommonId}-${nodeId}`,
           source: lastCommonId,
           target: nodeId,
           animated: hasPassed,
           style: { stroke: cColor, strokeWidth: hasPassed ? 4 : 2, strokeDasharray: hasPassed ? '6 4' : undefined },
           markerEnd: { type: MarkerType.ArrowClosed, color: cColor },
           ...countLabel(passedCommon, cColor),
         });
       }
       lastCommonId = nodeId;
    });

    setNodes(flowNodes);
    setEdges(flowEdges);
  }, [stops, internalStages, commonTrack, activeTrips, flowDepartments, historyOf, getTimeAgo, openMerge, mayMerge]);

  const onNodesChange = useCallback((changes: any) => {
    setNodes((nds) => applyNodeChanges(changes, nds));
  }, []);

  const schedulesOf = (id: string): ApiSchedule[] =>
    schedules.filter(s => s.target_type === 'Agenda' && String(s.target_id) === id);

  if (!workflow) {
    return (
      <div className="space-y-4">
        <Button icon={<ArrowLeftOutlined />} onClick={onBack}>Back to Workflow List</Button>
        <Empty description="Workflow not found" />
      </div>
    );
  }

  const renderAgendaDetails = (item: AgendaItem | null) => {
    if (!item) return null;
    const hist = historyOf(item.id);
    const sched = schedulesOf(item.id);
    const rejected = [...hist].reverse().find(h => h.action === 'Rejected');
    const published = [...hist].reverse().find(h => h.action === 'Published');
    const pending = sched.filter(s => s.status === 'Pending');

    const timelineItems = [
      ...hist.map(h => {
        const m = actionMeta(h.action);
        return {
          color: m.color,
          icon: m.icon,
          content: (
            <div className="pb-1">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-[13px] text-slate-800 dark:text-slate-100">{h.action}</span>
                <span className="text-[11px] text-slate-400 dark:text-slate-400 whitespace-nowrap">{h.date}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{h.user}{h.role ? ` · ${h.role}` : ''}</div>
              {h.comment && <div className="mt-1 text-[12px] text-slate-600 dark:text-slate-300 italic bg-slate-50 dark:bg-slate-900 rounded-md px-2 py-1">“{h.comment}”</div>}
            </div>
          ),
        };
      }),
      ...sched.map(s => ({
        color: s.status === 'Done' ? 'green' : s.status === 'Failed' ? 'red' : s.status === 'Cancelled' ? 'gray' : 'blue',
        icon: <ClockCircleOutlined />,
        content: (
          <div className="pb-1">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-[13px] text-slate-800 dark:text-slate-100">Scheduled · {s.action}</span>
              <Tag color={s.status === 'Pending' ? 'blue' : s.status === 'Done' ? 'success' : s.status === 'Failed' ? 'error' : 'default'} className="!m-0 !text-[10px]">{s.status}</Tag>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <CalendarOutlined /> {new Date(s.scheduled_for).toLocaleString()}
              {s.created_by && <span>· by {s.created_by.name}</span>}
            </div>
            {s.note && <div className="mt-1 text-[12px] text-slate-600 dark:text-slate-300 italic">{s.note}</div>}
            {s.error && <div className="mt-1 text-[12px] text-rose-600">{s.error}</div>}
          </div>
        ),
      })),
    ];

    return (
      <div className="space-y-6">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-600 mb-1">{item.departmentName}</div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mb-2">{item.title}</h3>
          <div className="flex flex-wrap gap-2 mb-4">
            <Tag color={statusTagColor(item.status)}>{item.status}</Tag>
            <span className="text-[12px] text-slate-500 dark:text-slate-400">By {(item.createdBy || '—').split(' ')[0]}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Chip icon={<CalendarOutlined />}>Started {item.createdAt || '—'}</Chip>
          {item.dueDate && <Chip icon={<FieldTimeOutlined />} tone="bg-rose-50 text-rose-600">Due {item.dueDate}</Chip>}
          {rejected && <Chip icon={<CloseCircleOutlined />} tone="bg-rose-50 text-rose-600">Rejected by {rejected.user}</Chip>}
          {published && <Chip icon={<FlagOutlined />} tone="bg-emerald-50 text-emerald-600">Published {published.date}</Chip>}
          {pending.length > 0 && <Chip icon={<ClockCircleOutlined />} tone="bg-indigo-50 text-indigo-600">Scheduled {pending[0].action}</Chip>}
        </div>

        {item.status === 'Under Review' && (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-100">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[13px] font-semibold text-indigo-900">Review Required</div>
                <div className="text-[12px] text-indigo-700">This agenda is awaiting review in the {item.currentStage} stage.</div>
              </div>
              <Button 
                type="primary" 
                className="bg-indigo-600 border-none shadow-md"
                onClick={() => {
                  setSelectedAgendaIdForReview(item.id);
                  setActiveModule('agenda');
                }}
              >
                Review Now
              </Button>
            </div>
          </div>
        )}

        <div>
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-4">Activity Log</h4>
          {timelineItems.length === 0 ? (
             <div className="text-[12px] text-slate-400 dark:text-slate-400 italic">No activity recorded yet.</div>
          ) : (
             <Timeline items={timelineItems} />
          )}
        </div>
      </div>
    );
  };

  const openAgenda = (item: AgendaItem) => { setDeptDetail(null); setStageDetail(null); setSelectedAgenda(item); };

  const renderAgendaRows = (trips: { item: AgendaItem }[]) => (
    trips.length === 0
      ? <div className="text-[12px] text-slate-400 dark:text-slate-400 italic py-2">No agendas here yet.</div>
      : <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {trips.map(t => (
            <div key={t.item.id} className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate text-slate-800 dark:text-slate-100">{t.item.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                  <Tag color={statusTagColor(t.item.status)} className="!m-0 !text-[10px]">{t.item.status}</Tag>
                  <span>{t.item.currentStage}</span>
                  {t.item.dueDate && <span>· Due {t.item.dueDate}</span>}
                </div>
              </div>
              <Button size="small" icon={<ArrowRightOutlined />} onClick={() => openAgenda(t.item)}>Open</Button>
            </div>
          ))}
        </div>
  );

  return (
    // The 118px offset assumes the desktop header height. On phones the header
    // wraps to two rows and the toolbar below it to three, so a viewport-locked
    // height clipped the canvas; under `lg` the page scrolls normally instead.
    <div className="space-y-3 animate-fadeIn flex flex-col min-h-[70vh] lg:h-[calc(100vh-118px)]">
      {/* Compact toolbar: navigation + identity + at-a-glance status counts */}
      <div className="flex items-center justify-between flex-wrap gap-x-4 gap-y-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Button icon={<ArrowLeftOutlined />} onClick={onBack} title="Back to workflow list">Back</Button>
          <Segmented
            value={progressView}
            onChange={(v) => setProgressView(v as 'flow' | 'calendar')}
            options={[
              { label: 'Flow', value: 'flow', icon: <EnvironmentOutlined /> },
              { label: 'Calendar', value: 'calendar', icon: <CalendarOutlined /> },
            ]}
          />
          <div className="min-w-0 pl-3 border-l border-slate-200 dark:border-slate-700">
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-[9px] font-bold uppercase tracking-widest text-indigo-500 dark:text-indigo-400 shrink-0">Progress Tracker</span>
              <h2 className="text-sm font-bold m-0 text-slate-800 dark:text-slate-100 truncate">{workflow.name}</h2>
            </div>
            <div className="text-slate-400 dark:text-slate-500 text-[11px] leading-tight">
              {activeTrips.length} item{activeTrips.length === 1 ? '' : 's'} in pipeline · {stops.length} stages
              {loadingLogs && <span className="ml-2 inline-flex items-center gap-1"><Spin size="small" /></span>}
            </div>
          </div>
        </div>
        {/* Status summary — compact chips; labels hide on small screens */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'Under Review', bg: 'bg-amber-50 dark:bg-amber-500/10', text: 'text-amber-700 dark:text-amber-300', icon: <ClockCircleOutlined /> },
            { key: 'Approved', bg: 'bg-emerald-50 dark:bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-300', icon: <CheckCircleOutlined /> },
            { key: 'Rejected', bg: 'bg-rose-50 dark:bg-rose-500/10', text: 'text-rose-700 dark:text-rose-300', icon: <CloseCircleOutlined /> },
            { key: 'Published', bg: 'bg-indigo-50 dark:bg-indigo-500/10', text: 'text-indigo-700 dark:text-indigo-300', icon: <FlagOutlined /> },
            // A document, not a "+". These chips are counters you can open, and a
            // plus on one reads as "create an agenda" — an offer this control does
            // not make. Draft here means written but not yet submitted into the
            // track, so the icon is the thing itself, not an action.
            { key: 'Draft', bg: 'bg-slate-100 dark:bg-slate-800', text: 'text-slate-600 dark:text-slate-300', icon: <FileTextOutlined /> },
          ].map(s => {
            const count = statusSummary[s.key] ?? 0;
            const hint = s.key === 'Draft'
              ? 'Drafts in this workflow’s departments that have not been submitted into it yet.'
              : bucketHint(s.key, permissions);
            return (
              <Tooltip key={s.key} title={count > 0 ? `${hint} Click to list them.` : hint}>
                <button
                  type="button"
                  disabled={count === 0}
                  aria-pressed={statusFocus === s.key}
                  aria-label={`${count} ${s.key}`}
                  onClick={() => setStatusFocus(f => (f === s.key ? null : s.key))}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 transition-all ${s.bg} ${
                    count === 0
                      ? 'opacity-50 cursor-default'
                      : 'cursor-pointer hover:brightness-95 dark:hover:brightness-125'
                  } ${statusFocus === s.key ? 'ring-2 ring-indigo-400 dark:ring-indigo-500' : ''}`}
                >
                  <span className={`text-xs ${s.text}`}>{s.icon}</span>
                  <span className={`text-sm font-bold leading-none ${s.text}`}>{count}</span>
                  <span className={`text-[10px] font-medium ${s.text} opacity-80 hidden sm:inline`}>{s.key}</span>
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>

      {/* Time-travel: view the tracker live, or as of a chosen day.
          Labelled "Rewind to" rather than the bare "View" it used to carry: sitting
          a click away from a Calendar view, an unlabelled date picker reads as
          "pick a meeting date", which is the one thing it does not do. */}
      <div className="shrink-0 flex flex-wrap items-center gap-2">
        <Tooltip title="Replays this workflow as it stood on a past date — which agendas had reached which stage. It does not schedule anything, and it is not the meeting date; for that, use the Calendar view.">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 cursor-help border-b border-dotted border-slate-300 dark:border-slate-600">
            Rewind to
          </span>
        </Tooltip>
        <button
          onClick={() => setAsOfDate(null)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            !asOfDate ? 'bg-emerald-500 text-white shadow-sm' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${!asOfDate ? 'bg-white animate-pulse' : 'bg-emerald-500'}`} /> Live
        </button>
        <div className="flex items-center gap-1">
          {weekDays.map(d => {
            const active = !!asOfDate && d.isSame(asOfDate, 'day');
            const isToday = d.isSame(dayjs(), 'day');
            const future = d.isAfter(dayjs(), 'day');
            return (
              <button
                key={d.format('YYYY-MM-DD')}
                disabled={future}
                onClick={() => setAsOfDate(d)}
                className={`w-11 rounded-lg py-1 text-center transition-colors ${
                  active ? 'bg-indigo-600 text-white shadow-sm'
                  : future ? 'bg-slate-50 dark:bg-slate-900 text-slate-300 dark:text-slate-700 cursor-not-allowed'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <div className="text-[9px] uppercase opacity-70 leading-none">{d.format('ddd')}</div>
                <div className={`text-sm font-bold leading-tight ${isToday && !active ? 'text-indigo-500 dark:text-indigo-400' : ''}`}>{d.format('D')}</div>
              </button>
            );
          })}
        </div>
        <DatePicker
          size="small"
          placeholder="Earlier date…"
          value={asOfDate}
          onChange={(d) => setAsOfDate(d)}
          allowClear
          // Only the past: this rewinds a record of what happened, so a future
          // date has nothing to show and would read as scheduling.
          disabledDate={(d) => d.isAfter(dayjs(), 'day')}
        />
        {asOfDate && (
          <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
            As of {asOfDate.format('MMM D, YYYY')} · <button className="underline hover:no-underline" onClick={() => setAsOfDate(null)}>back to live</button>
          </span>
        )}
        <span className="ml-auto text-[11px] text-slate-400 dark:text-slate-500 hidden lg:inline">
          {progressView === 'flow'
            ? 'Drag or scroll to move · click a card for details'
            : 'Calendar: meeting dates and the decisions taken · Rewind: how the workflow stood on a past day'}
        </span>
      </div>

      {/* Agendas whose meeting date or created date falls on the selected day */}
      {asOfDate && (() => {
        const entries = workflowAgendasByDay[asOfDate.format('YYYY-MM-DD')] || [];
        return (
          <div className="shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Agendas on {asOfDate.format('ddd, MMM D, YYYY')}
              <span className="ml-1 font-medium normal-case text-slate-400">({entries.length})</span>
            </div>
            {entries.length === 0 ? (
              <div className="text-xs text-slate-400 dark:text-slate-500 italic">No meeting or created agendas on this date.</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {entries.map((e, i) => (
                  <button
                    key={`${e.item.id}-${e.kind}-${i}`}
                    onClick={() => setSelectedAgenda(e.item)}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-left hover:border-indigo-400 hover:bg-indigo-50/50 dark:hover:bg-indigo-500/10 transition-colors"
                  >
                    {e.kind === 'meeting'
                      ? <span className="w-2 h-2 rounded-full shrink-0" style={{ background: STATUS_DOT[e.item.status] || '#94a3b8' }} />
                      : <span className="w-2 h-2 rounded-full shrink-0 border-2 border-sky-400" />}
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[200px]">{e.item.title}</span>
                    <Tag className="!m-0 !text-[9px]" color={e.kind === 'meeting' ? 'blue' : 'cyan'}>{e.kind === 'meeting' ? 'Meeting' : 'Created'}</Tag>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {progressView === 'calendar' && (
        <Card
          variant="borderless"
          className="agenda-cal flex-1 min-h-0 flex flex-col overflow-hidden shadow-inner bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl"
          // The card owns the leftover height and hands it to the grid, which is
          // what makes the month fit the screen instead of running past the fold.
          styles={{ body: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: 16 } }}
        >
          <style>{`
            .agenda-cal .ant-picker-calendar-date { border-radius: 8px; transition: background .15s ease, border-color .15s ease; }
            .agenda-cal .ant-picker-cell-in-view .ant-picker-calendar-date:hover { background: rgba(99,102,241,.06); }
            .agenda-cal .ant-picker-calendar-date-value { font-weight: 500; }
            .agenda-cal .ant-picker-calendar-date-today { border-top-color: #6366f1 !important; background: rgba(99,102,241,.05); }
            .agenda-cal .ant-picker-calendar-date-today .ant-picker-calendar-date-value { color: #6366f1; font-weight: 700; }
            .agenda-cal .ant-picker-cell-selected .ant-picker-calendar-date { background: rgba(99,102,241,.12) !important; border-top-color: #6366f1 !important; }
            .agenda-cal .ant-picker-cell-selected .ant-picker-calendar-date-value { color: #4f46e5 !important; font-weight: 700; }
            .agenda-cal .ant-picker-cell:not(.ant-picker-cell-in-view) .ant-picker-calendar-date-value { color: #cbd5e1; }
            .agenda-cal .ant-picker-calendar-header { padding: 4px 6px 14px; gap: 8px; }
            .dark .agenda-cal .ant-picker-cell-in-view .ant-picker-calendar-date:hover { background: rgba(129,140,248,.12); }
            .dark .agenda-cal .ant-picker-calendar-date-today { background: rgba(129,140,248,.08); }
            .dark .agenda-cal .ant-picker-cell-selected .ant-picker-calendar-date { background: rgba(129,140,248,.18) !important; }
            .dark .agenda-cal .ant-picker-cell:not(.ant-picker-cell-in-view) .ant-picker-calendar-date-value { color: #475569; }

            /* Fit the month to the space it has. antd sizes a fullscreen calendar
               from its cells — a fixed 86px of content per day, so six weeks decide
               the height and the page scrolls. Here the grid takes the card's
               leftover height, the rows share it, and a day with more entries than
               fit scrolls inside its own cell. */
            .agenda-cal .cal-grid { flex: 1; min-height: 0; display: flex; flex-direction: column; }
            .agenda-cal .cal-grid .ant-picker-calendar,
            .agenda-cal .cal-grid .ant-picker-calendar .ant-picker-panel {
              height: 100%; display: flex; flex-direction: column; min-height: 0;
            }
            .agenda-cal .cal-grid .ant-picker-calendar .ant-picker-body { flex: 1; min-height: 0; padding: 0; }
            .agenda-cal .cal-grid table.ant-picker-content { height: 100%; table-layout: fixed; }
            .agenda-cal .cal-grid .ant-picker-cell { vertical-align: top; }
            .agenda-cal .cal-grid .ant-picker-calendar-date {
              height: 100%; display: flex; flex-direction: column; min-height: 0; padding-top: 2px;
            }
            .agenda-cal .cal-grid .ant-picker-calendar-date-content {
              height: auto !important; flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin;
            }
            .agenda-cal .cal-grid .ant-picker-calendar-date-content::-webkit-scrollbar { width: 4px; }
            .agenda-cal .cal-grid .ant-picker-calendar-date-content::-webkit-scrollbar-thumb {
              background: rgba(100,116,139,.35); border-radius: 4px;
            }
          `}</style>
          {/* --- Header: month navigation, mode switch, status filter --------- */}
          <div className="shrink-0 flex flex-wrap items-center gap-2 sm:gap-3 mb-3">
            <div className="flex items-center gap-1">
              <Button size="small" type="text" aria-label="Previous month" onClick={() => setCalMonth(m => m.subtract(1, 'month'))}>‹</Button>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100 min-w-[130px] text-center tabular-nums">
                {calMonth.format('MMMM YYYY')}
              </span>
              <Button size="small" type="text" aria-label="Next month" onClick={() => setCalMonth(m => m.add(1, 'month'))}>›</Button>
              <Button
                size="small"
                onClick={() => { setCalMonth(dayjs()); setCalDay(dayjs().format('YYYY-MM-DD')); }}
              >
                Today
              </Button>
            </div>

            <Segmented
              size="small"
              value={calMode}
              onChange={(v) => setCalMode(v as 'month' | 'schedule')}
              options={[
                { label: 'Month', value: 'month' },
                { label: 'Schedule', value: 'schedule' },
              ]}
            />

            {/* Status filter as chips rather than a dropdown: on a board like this
                the counts ARE the information, so they should be on screen. */}
            <div className="flex items-center gap-1.5 flex-wrap ml-auto">
              <button
                onClick={() => setCalStatusFilter('All')}
                className={`text-[10px] font-bold uppercase tracking-wide px-2 py-1 rounded-full border transition-colors ${
                  calStatusFilter === 'All'
                    ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                    : 'bg-transparent text-slate-500 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                All {calMonthTotal}
              </button>
              {Object.entries(STATUS).map(([name, d]) => {
                const n = calMonthCounts[name] || 0;
                if (!n) return null;
                const on = calStatusFilter === name;
                return (
                  <button
                    key={name}
                    title={d.meaning}
                    onClick={() => setCalStatusFilter(on ? 'All' : name)}
                    className="text-[10px] font-bold uppercase tracking-wide px-2 py-1 rounded-full border transition-colors"
                    style={{
                      background: on ? d.color : `${d.color}14`,
                      color: on ? '#fff' : d.color,
                      borderColor: on ? d.color : `${d.color}40`,
                    }}
                  >
                    {d.label} {n}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="shrink-0 inline-flex flex-wrap items-center gap-4 px-3 py-1.5 mb-3 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-700 rounded-lg">
            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-indigo-500" /> Meeting date (dot colored by status)</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full border-2 border-sky-400" /> Created date</span>
            {/* Square, not a dot: decisions are a different kind of thing from the
                dates an agenda is merely plotted on, and each action has its own hue. */}
            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-sky-500" /> Decision taken — square, coloured by action</span>
            <span className="hidden sm:inline text-slate-400 dark:text-slate-500">Click a day for everything scheduled on it and everything that happened</span>
          </div>

          {/* --- Month grid (hidden on phones, where Schedule reads better) --- */}
          {calMode === 'month' && (
            <div className="hidden sm:block cal-grid">
              <Calendar
                fullscreen
                value={calMonth}
                onSelect={(d, { source }) => {
                  if (source === 'date') setCalDay(d.format('YYYY-MM-DD'));
                  setCalMonth(d);
                }}
                headerRender={() => null}
                cellRender={(current: Dayjs, info) => {
                  if (info.type !== 'date') return info.originNode;
                  const day = current.format('YYYY-MM-DD');
                  const entries = calEntriesFor(day);
                  const events = eventsFor(day);
                  if (!entries.length && !events.length) return null;
                  return (
                    <div className="flex flex-col gap-0.5">
                      {/* What happened on the day, above what is merely scheduled
                          for it: a decision is the news, a meeting date is a plan. */}
                      {events.slice(0, 2).map(({ item, entry, at }) => {
                        const color = ACTION_COLOR[entry.action] || '#94a3b8';
                        return (
                          <Popover
                            key={`${entry.id}-${item.id}`}
                            content={(
                              <div className="text-xs max-w-[260px]">
                                <div className="font-semibold text-slate-800 dark:text-slate-100 break-words">{item.title}</div>
                                <div className="mt-1 text-slate-700 dark:text-slate-200">
                                  <span className="font-semibold">{entry.user}</span>
                                  {entry.role ? <span className="text-slate-400"> ({entry.role})</span> : null}
                                  {' '}{actionPhrase(entry.action)} it
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {dayjs(at).format('h:mm A')} · {item.departmentName || '—'}
                                </div>
                                {entry.comment && (
                                  <div className="mt-1 text-[11px] italic text-slate-600 dark:text-slate-300 border-l-2 pl-1.5" style={{ borderColor: color }}>
                                    “{entry.comment}”
                                  </div>
                                )}
                              </div>
                            )}
                          >
                            <button
                              onClick={(ev) => { ev.stopPropagation(); setSelectedAgenda(item); }}
                              className="flex items-center gap-1.5 text-left w-full rounded-md px-1.5 py-[3px] transition-colors hover:brightness-95 dark:hover:brightness-125"
                              style={{ background: `${color}1f` }}
                            >
                              <span className="w-1.5 h-1.5 rounded-sm shrink-0" style={{ background: color }} />
                              <span className="text-[10px] font-bold truncate" style={{ color }}>
                                {entry.action}
                              </span>
                              <span className="text-[10px] truncate text-slate-600 dark:text-slate-300">
                                {entry.user}
                              </span>
                            </button>
                          </Popover>
                        );
                      })}
                      {events.length > 2 && (
                        <span className="text-[9px] font-semibold text-emerald-600 dark:text-emerald-400 pl-1">
                          +{events.length - 2} more decisions
                        </span>
                      )}

                      {entries.slice(0, 3).map((e, i) => (
                        <Popover
                          key={`${e.item.id}-${e.kind}-${i}`}
                          content={(
                            <div className="text-xs max-w-[240px]">
                              <div className="font-semibold text-slate-800 dark:text-slate-100 break-words">{e.item.title}</div>
                              <div className="text-slate-500 dark:text-slate-400">
                                {e.item.departmentName} · {statusOf(e.item.status).label}
                              </div>
                              <div className="mt-0.5 text-[11px] font-semibold" style={{ color: e.kind === 'meeting' ? '#6366f1' : '#0ea5e9' }}>
                                {e.kind === 'meeting' ? '📅 Meeting date' : '🆕 Created date'}
                              </div>
                            </div>
                          )}
                        >
                          <button
                            onClick={(ev) => { ev.stopPropagation(); setSelectedAgenda(e.item); }}
                            className="flex items-center gap-1.5 text-left w-full rounded-md px-1.5 py-[3px] bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            style={{ borderLeft: `3px solid ${e.kind === 'meeting' ? (STATUS_DOT[e.item.status] || '#94a3b8') : '#38bdf8'}` }}
                          >
                            {e.kind === 'meeting' ? (
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: STATUS_DOT[e.item.status] || '#94a3b8' }} />
                            ) : (
                              <span className="w-1.5 h-1.5 rounded-full shrink-0 border border-sky-400 bg-transparent" title="Created date" />
                            )}
                            <span className="text-[10px] font-medium truncate text-slate-700 dark:text-slate-200">{e.item.title}</span>
                          </button>
                        </Popover>
                      ))}
                      {entries.length > 3 && (
                        <span className="text-[9px] font-semibold text-indigo-500 pl-1">+{entries.length - 3} more</span>
                      )}
                    </div>
                  );
                }}
              />
            </div>
          )}

          {/* --- Schedule list ------------------------------------------------
              Rendered in both modes: it IS the Schedule mode, and in Month mode it
              stays as the phone fallback (`sm:hidden`) because a 7-column grid of
              multi-line cards is unreadable under ~640px. */}
          {(
            <div className={calMode === 'schedule' ? '' : 'sm:hidden'}>
              {calMonthEntries.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={<span className="text-xs text-slate-400">Nothing scheduled in {calMonth.format('MMMM YYYY')}</span>}
                />
              ) : (
                <div className="space-y-4">
                  {calMonthEntries.map(({ key, entries }) => {
                    const d = dayjs(key);
                    const isToday = d.isSame(dayjs(), 'day');
                    return (
                      <div key={key} className="flex gap-3">
                        {/* Date gutter — the anchor you scan down. */}
                        <div
                          className={`shrink-0 w-12 text-center rounded-lg py-1.5 ${
                            isToday
                              ? 'bg-indigo-500 text-white'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <div className="text-[9px] font-bold uppercase tracking-wide opacity-70">{d.format('ddd')}</div>
                          <div className="text-base font-bold leading-none tabular-nums">{d.format('D')}</div>
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {entries.map((e, i) => {
                            const s = statusOf(e.item.status);
                            return (
                              <button
                                key={`${e.item.id}-${e.kind}-${i}`}
                                onClick={() => setSelectedAgenda(e.item)}
                                className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-sm transition-all"
                                style={{ borderLeftWidth: 3, borderLeftColor: e.kind === 'meeting' ? s.color : '#38bdf8' }}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 break-words min-w-0">
                                    {e.item.title}
                                  </span>
                                  <span
                                    title={s.meaning}
                                    className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full shrink-0 whitespace-nowrap"
                                    style={{ background: `${s.color}1f`, color: s.color }}
                                  >
                                    {s.label}
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  <span>{e.kind === 'meeting' ? '📅 Meeting date' : '🆕 Created'}</span>
                                  {e.item.departmentName && <span>· {e.item.departmentName}</span>}
                                  {e.item.currentStage && <span>· {e.item.currentStage}</span>}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* --- Selected day panel ------------------------------------------- */}
          {calDay && calMode === 'month' && (
            // Capped and scrollable: a busy day used to grow this panel until it
            // pushed the month grid off the bottom of the screen.
            <div className="hidden sm:block shrink-0 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 max-h-[34%] overflow-y-auto">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {dayjs(calDay).format('dddd, D MMMM YYYY')}
                </span>
                <Button size="small" type="text" onClick={() => setCalDay(null)}>Clear</Button>
              </div>

              {/* What happened on this day, in this workflow. */}
              {eventsFor(calDay).length > 0 && (
                <div className="mb-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
                    Activity ({eventsFor(calDay).length})
                  </div>
                  <div className="space-y-1">
                    {eventsFor(calDay).map(({ item, entry, at }) => {
                      const color = ACTION_COLOR[entry.action] || '#94a3b8';
                      return (
                        <button
                          key={`${entry.id}-${item.id}`}
                          onClick={() => setSelectedAgenda(item)}
                          className="w-full text-left flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                        >
                          <span className="w-2 h-2 rounded-sm shrink-0 mt-1" style={{ background: color }} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
                              <span className="font-semibold">{entry.user}</span>
                              {entry.role ? <span className="text-slate-400 dark:text-slate-500"> ({entry.role})</span> : null}
                              {' '}{actionPhrase(entry.action)}{' '}
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400 break-words">{item.title}</span>
                            </span>
                            <span className="block text-[10px] text-slate-400 dark:text-slate-500">
                              {dayjs(at).format('h:mm A')}
                              {entry.comment ? ` · “${entry.comment}”` : ''}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {calEntriesFor(calDay).length === 0 ? (
                eventsFor(calDay).length === 0 && (
                  <div className="text-xs text-slate-400 dark:text-slate-500">Nothing scheduled or decided on this day.</div>
                )
              ) : (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  <div className="sm:col-span-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Scheduled ({calEntriesFor(calDay).length})
                  </div>
                  {calEntriesFor(calDay).map((e, i) => {
                    const s = statusOf(e.item.status);
                    return (
                      <button
                        key={`${e.item.id}-${e.kind}-${i}`}
                        onClick={() => setSelectedAgenda(e.item)}
                        className="text-left rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                        style={{ borderLeftWidth: 3, borderLeftColor: e.kind === 'meeting' ? s.color : '#38bdf8' }}
                      >
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 break-words">{e.item.title}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                          {s.label} · {e.item.departmentName || '—'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      <div
        ref={flowWrapRef}
        style={progressView === 'calendar' && !isFullscreen ? { display: 'none' } : undefined}
        className={`relative bg-slate-50 dark:bg-slate-900 overflow-hidden ${
          isFullscreen ? 'w-full h-full' : 'flex-1 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-inner'
        }`}
      >
        <Button
          className="!absolute top-3 right-3 z-10 shadow-md"
          icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
          onClick={toggleFullscreen}
        >
          {isFullscreen ? 'Exit full screen' : 'Full screen'}
        </Button>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onNodeClick={onNodeClick}
          nodeTypes={nodeTypes}
          colorMode={isDark ? 'dark' : 'light'}
          fitView
          fitViewOptions={{ padding: 0.4 }}
          minZoom={0.2}
          maxZoom={1.5}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={true}
          panOnDrag={true}
          panOnScroll={true}
          selectionOnDrag={false}
          zoomOnScroll={false}
        >
          <Background color={isDark ? '#334155' : '#cbd5e1'} gap={20} size={1} />
          <Controls className="shadow-sm rounded-md overflow-hidden" />
          <MiniMap
            nodeColor={(n) => {
              if (n.type === 'progressStageNode') return '#818cf8';
              return isDark ? '#475569' : '#cbd5e1';
            }}
            bgColor={isDark ? '#0f172a' : '#ffffff'}
            maskColor={isDark ? 'rgba(2, 6, 23, 0.6)' : 'rgba(248, 250, 252, 0.7)'}
            className="shadow-sm rounded-md !border !border-slate-200 dark:!border-slate-700"
          />
        </ReactFlow>

        {/* Empty state — nothing to render */}
        {nodes.length === 0 && (
          <div className="absolute inset-0 z-[5] flex items-center justify-center pointer-events-none">
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={<span className="text-slate-500 dark:text-slate-400 text-sm">No department activity to display for this workflow yet</span>}
            />
          </div>
        )}
      </div>

      <Drawer
        title={<span className="text-slate-800 dark:text-slate-100 font-bold">Agenda Details</span>}
        placement="right"
        size={450}
        onClose={() => setSelectedAgenda(null)}
        open={!!selectedAgenda}
        styles={{ body: { padding: '24px' } }}
        className="bg-white dark:bg-slate-900"
      >
        {renderAgendaDetails(selectedAgenda)}
      </Drawer>

      <Modal
        title={<span className="font-bold">Merge agendas at “{mergeStageLabel}”</span>}
        open={!!mergeTrips}
        onCancel={() => (merging ? null : setMergeTrips(null))}
        mask={{ closable: !merging }}
        footer={[
          <Button key="cancel" onClick={() => setMergeTrips(null)} disabled={merging}>Cancel</Button>,
          <Button key="draft" onClick={() => runMerge(false)} loading={merging}>Merge only</Button>,
          <Button key="pass" type="primary" onClick={() => runMerge(true)} loading={merging}>Merge &amp; pass</Button>,
        ]}
      >
        <div className="space-y-4 py-1">
          <div>
            <div className="text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Merged agenda title</div>
            <Input value={mergeTitle} onChange={(e) => setMergeTitle(e.target.value)} placeholder="e.g. Regular Meeting of the City Council" />
          </div>
          <div>
            <div className="text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-2">
              Select agendas to combine into one ({mergeSelected.length}/{mergeTrips?.length ?? 0})
            </div>
            <Checkbox.Group
              className="!flex !flex-col gap-2 w-full"
              value={mergeSelected}
              onChange={(v) => setMergeSelected(v as string[])}
            >
              {(mergeTrips ?? []).map(t => (
                <Checkbox key={t.item.id} value={t.item.id} className="w-full !ml-0">
                  <span className="inline-flex flex-col">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">{t.item.departmentName}</span>
                    <span className="text-[13px] font-medium text-slate-800 dark:text-slate-100">{t.item.title}</span>
                  </span>
                </Checkbox>
              ))}
            </Checkbox.Group>
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-400">
            “Merge &amp; pass” creates one combined agenda and submits it to the next stage. “Merge only” saves it as a draft in Merged Agenda Items.
          </div>
        </div>
      </Modal>

      {/* Department node popup */}
      <Modal
        open={!!deptDetail}
        onCancel={() => setDeptDetail(null)}
        footer={null}
        title={<span className="font-bold">{deptDetail?.department?.name} · Department</span>}
      >
        {deptDetail && (() => {
          const c = deptDetail.statusCounts ?? { approved: 0, rejected: 0, underReview: 0, published: 0, draft: 0, total: 0 };
          const total: number = deptDetail.totalStages ?? 0;
          const cur: number = deptDetail.currentStage ?? 0;
          const pct = total > 0 ? Math.round((cur / Math.max(1, total - 1)) * 100) : 0;
          const deptTrips = activeTrips.filter(t => t.item.departmentId === deptDetail.department.id);
          return (
            <div className="space-y-4 py-1">
              <div className="flex flex-wrap gap-2">
                <Chip icon={<CheckCircleOutlined />} tone="bg-emerald-50 text-emerald-600">{c.approved} Approved</Chip>
                <Chip icon={<CloseCircleOutlined />} tone="bg-rose-50 text-rose-600">{c.rejected} Rejected</Chip>
                <Chip icon={<ClockCircleOutlined />} tone="bg-amber-50 text-amber-700">{c.underReview} Under review</Chip>
                <Chip icon={<FlagOutlined />} tone="bg-blue-50 text-blue-600">{c.published} Published</Chip>
                <Chip icon={<FileTextOutlined />} tone="bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">{c.draft} Draft</Chip>
              </div>
              {deptDetail.isActive && total > 0 && (
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    <span>Progress</span><span>Stage {Math.min(cur + 1, total)}/{total} · {pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-emerald-400 to-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )}
              <div>
                <div className="text-[12px] font-semibold text-slate-600 dark:text-slate-300 mb-2">Agendas in this department ({deptTrips.length})</div>
                {renderAgendaRows(deptTrips)}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Stage node popup */}
      <Modal
        open={!!stageDetail}
        onCancel={() => setStageDetail(null)}
        footer={null}
        title={<span className="font-bold">{stageDetail?.label} · Stage</span>}
      >
        {stageDetail && (
          <div className="space-y-4 py-1">
            <div className="text-[12px] text-slate-500 dark:text-slate-400">
              {stageDetail.trips.length} agenda{stageDetail.trips.length === 1 ? '' : 's'} currently at this stage.
            </div>
            {stageDetail.trips.length >= 2 && stageDetail.onMergeStage && (
              <Button
                type="primary"
                icon={<FileDoneOutlined />}
                onClick={() => { const s = stageDetail; setStageDetail(null); s.onMergeStage!(s.label, s.trips); }}
              >
                Merge {stageDetail.trips.length} into one
              </Button>
            )}
            {renderAgendaRows(stageDetail.trips)}
          </div>
        )}
      </Modal>

      {/* What a counter counted. Opened by clicking one of the status chips. */}
      <Drawer
        open={!!statusFocus}
        onClose={() => setStatusFocus(null)}
        placement="right"
        width={420}
        title={statusFocus ? `${statusFocus} · ${focusedItems.length}` : ''}
        styles={{ body: { padding: 16 } }}
      >
        {statusFocus && (
          <>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-3">
              {statusFocus === 'Draft'
                ? 'Drafts in this workflow’s departments that have not been submitted into it yet.'
                : bucketHint(statusFocus, permissions)}
            </p>
            {focusedItems.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing in this bucket" />
            ) : (
              <div className="space-y-2">
                {focusedItems.map(item => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setStatusFocus(null);
                      setSelectedAgendaIdForReview(item.id);
                      setActiveModule('agenda');
                    }}
                    className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-700 p-3 transition-all hover:-translate-y-px hover:shadow-sm hover:border-indigo-300 dark:hover:border-indigo-700"
                  >
                    <div className="font-semibold text-sm text-slate-800 dark:text-slate-100 leading-snug break-words">
                      {item.title}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="truncate">{item.departmentName}</span>
                      {item.currentStage && <span className="truncate">{item.currentStage}</span>}
                      {/* The item's own status, which for a non-overseer can differ
                          from the bucket it was counted in — say so rather than
                          leaving the two silently at odds. */}
                      {item.status !== statusFocus && (
                        <span className="text-slate-500 dark:text-slate-400">status: {item.status}</span>
                      )}
                    </div>
                    <div className="mt-2 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                      Open agenda →
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
};
