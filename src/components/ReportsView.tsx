"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { Card, Select, Input, Button, Row, Col, App, Segmented, Empty } from 'antd';
import { ResponsiveTable, CardField } from './ResponsiveTable';
import {
  DownloadOutlined, CalendarOutlined, FilterOutlined, SearchOutlined,
  ArrowRightOutlined, TableOutlined, HistoryOutlined,
} from '@ant-design/icons';
import { useAuth } from '../context/AuthContext';
import { agendaApi } from '../lib/services';
import { auditEntryAdapter } from '../lib/adapters';
import { scopeDescription, scopeLabel } from '../lib/rbac';
import { ACTION_COLOR, actionPhrase, statusOf } from '../lib/status';
import { AuditLogEntry } from '../data/mockData';
import { ApiError } from '../lib/api';

// Every action the audit feed can record, for the filter dropdown. Derived from
// the shared colour table so a newly recorded action can never go missing here.
const ALL_ACTIONS = Object.keys(ACTION_COLOR);

/** A small "Draft -> Under Review" chip pair. The heart of the trail: an entry
 *  that only says "Approved" doesn't tell you what actually changed. */
const StatusChange: React.FC<{ entry: AuditLogEntry }> = ({ entry }) => {
  if (!entry.fromStatus && !entry.toStatus) {
    return <span className="text-slate-300 dark:text-slate-600">—</span>;
  }
  const from = entry.fromStatus ? statusOf(entry.fromStatus) : null;
  const to = entry.toStatus ? statusOf(entry.toStatus) : null;
  const chip = (d: ReturnType<typeof statusOf>) => (
    <span
      title={d.meaning}
      className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full whitespace-nowrap"
      style={{ background: `${d.color}1f`, color: d.color }}
    >
      {d.label}
    </span>
  );
  // Same status either side means the event didn't move the item (a comment, an
  // edit). Showing one chip instead of "X -> X" keeps that honest and quiet.
  if (from && to && entry.fromStatus === entry.toStatus) {
    return <span className="inline-flex items-center gap-1">{chip(to)}<span className="text-[10px] text-slate-400">no change</span></span>;
  }
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {from && chip(from)}
      {from && to && <ArrowRightOutlined className="text-[9px] text-slate-400" />}
      {to && chip(to)}
    </span>
  );
};

export const ReportsView: React.FC = () => {
  const { permissions } = useAuth();
  const { message } = App.useApp();
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState<string>('All');
  const [filterDept, setFilterDept] = useState<string>('All');
  const [searchText, setSearchText] = useState('');
  const [view, setView] = useState<'table' | 'timeline'>('table');

  /** Slug for the exported filename, so a download states the scope it covers. */
  const SCOPE_SLUG: Record<string, string> = {
    all: 'organisation',
    department: 'department',
    assigned: 'my-items',
    published: 'published',
  };
  const clearFilters = () => {
    setSearchText('');
    setFilterAction('All');
    setFilterDept('All');
  };

  // Audit history is not part of the agenda summary list (it's empty there), so
  // we load the dedicated cross-agenda audit feed from the API. The server scopes
  // it to the agendas this user may read, which is what lets History be open to
  // every authorized role rather than admins only — a Reviewer gets a real trail
  // of their own items instead of an empty page or the whole city's.
  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const page = await agendaApi.auditLog({ size: 500 });
        if (!active) return;
        const rows = page.items
          .map(auditEntryAdapter)
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setEntries(rows);
      } catch (err) {
        if (active) message.error(err instanceof ApiError ? err.message : 'Failed to load audit log');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [message]);

  // ---- What this log can actually contain, for this reader ----
  //
  // The server scopes the feed to the agendas this user may read, so the shape of
  // the page has to follow it. Offering all thirty departments to a Creator whose
  // trail only ever holds their own — or to a Department Admin who has exactly
  // one — is a filter with one live option and twenty-nine dead ones. The list is
  // therefore derived from the events in hand rather than from the org roster.
  const departmentsInLog = useMemo(() => {
    const names = new Set<string>();
    entries.forEach(e => { if (e.departmentName) names.add(e.departmentName); });
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [entries]);

  // Below two departments there is nothing to choose between, and nothing for a
  // Department column to distinguish.
  const spansDepartments = departmentsInLog.length > 1;
  // Held rather than reset in an effect, so a filter set at "all" scope survives
  // being hidden and returns if the log widens again.
  const effectiveDept = spansDepartments ? filterDept : 'All';

  // Counts the department filter only while it is on screen, so the badge cannot
  // advertise a filter the reader has no control for.
  const activeFilterCount = [searchText, filterAction !== 'All', effectiveDept !== 'All'].filter(Boolean).length;

  const filteredHistory = useMemo(
    () =>
      entries.filter(item => {
        const actionMatch = filterAction === 'All' || item.action === filterAction;
        const deptMatch = effectiveDept === 'All' || item.departmentName === effectiveDept;
        const q = searchText.toLowerCase();
        const textMatch =
          item.agendaTitle.toLowerCase().includes(q) ||
          item.user.toLowerCase().includes(q) ||
          (item.comment || '').toLowerCase().includes(q) ||
          (item.stageName || '').toLowerCase().includes(q);
        return actionMatch && deptMatch && textMatch;
      }),
    [entries, filterAction, effectiveDept, searchText]
  );

  const handleExportCsv = () => {
    if (filteredHistory.length === 0) {
      message.info('No audit events to export.');
      return;
    }
    // The export is the record of record — it carries the full transition, not
    // just the verb, so a downloaded log stands on its own.
    const headers = [
      'Timestamp (ISO)', 'Date', 'Agenda Title', 'Department', 'Executive', 'Role',
      'Action', 'Stage', 'Status Before', 'Status After', 'Comment',
    ];
    const esc = (v: string) => `"${(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredHistory.map(h =>
      [
        h.timestamp, h.date, h.agendaTitle, h.departmentName, h.user, h.role,
        h.action, h.stageName || '', h.fromStatus || '', h.toStatus || '', h.comment || '',
      ].map(esc).join(',')
    );
    const csv = [headers.map(esc).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    // The scope is in the filename: this file is the record of what *this* reader
    // could see, and unlabelled it would be indistinguishable from the city-wide log.
    const scopeSlug = SCOPE_SLUG[permissions?.data_scope || ''] || 'scoped';
    a.download = `audit-log-${scopeSlug}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Every column is single-line: headers and cells never wrap to a second row —
  // anything too wide is cut with an ellipsis, with the full text on hover.
  const columns = [
    {
      // The one column that is never abbreviated: a timestamp cut short ("Aug 7,
      // 2026, 08…") is useless, so it gets width enough for the full value and
      // keeps its own nowrap instead of the shared ellipsis treatment.
      title: 'Action Date/Time',
      dataIndex: 'date',
      key: 'date',
      width: 215,
      render: (date: string) => (
        <span className="text-slate-500 dark:text-slate-400 text-xs whitespace-nowrap">
          <CalendarOutlined className="mr-1" /> {date}
        </span>
      )
    },
    {
      title: 'Agenda File Title',
      dataIndex: 'agendaTitle',
      key: 'agendaTitle',
      ellipsis: true,
      render: (title: string) => (
        <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 block truncate" title={title}>
          {title}
        </span>
      )
    },
    // A column that reads the same on every row tells the reader nothing and takes
    // 180px from the ones that do. The scope chip in the header already says which
    // department a single-department log belongs to.
    ...(spansDepartments ? [{
      title: 'Department',
      dataIndex: 'departmentName',
      key: 'departmentName',
      width: 180,
      ellipsis: true,
      render: (name: string) => (
        name
          ? <span className="block truncate" title={name}>{name}</span>
          : <span className="text-slate-400 dark:text-slate-400">—</span>
      ),
    }] : []),
    {
      title: 'Action Executive',
      dataIndex: 'user',
      key: 'user',
      width: 150,
      ellipsis: true,
      render: (user: string, record: AuditLogEntry) => (
        <div className="text-xs min-w-0" title={record.role ? `${user} · ${record.role}` : user}>
          <div className="font-medium truncate">{user}</div>
          {record.role && <div className="text-[10px] text-slate-400 dark:text-slate-400 truncate">{record.role}</div>}
        </div>
      )
    },
    {
      title: 'Decision Action',
      dataIndex: 'action',
      key: 'action',
      width: 140,
      ellipsis: true,
      render: (action: string) => (
        <span
          className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full whitespace-nowrap"
          style={{ background: `${ACTION_COLOR[action] || '#94a3b8'}1f`, color: ACTION_COLOR[action] || '#64748b' }}
        >
          {action}
        </span>
      )
    },
    {
      title: 'Workflow Stage',
      dataIndex: 'stageName',
      key: 'stageName',
      width: 150,
      ellipsis: true,
      render: (stage: string | undefined) => (
        stage
          ? <span className="text-xs block truncate" title={stage}>{stage}</span>
          : <span className="text-slate-300 dark:text-slate-600">—</span>
      ),
    },
    {
      // The column that turns a list of verbs into an audit trail.
      title: 'Status Change',
      key: 'statusChange',
      width: 210,
      render: (_: unknown, record: AuditLogEntry) => <StatusChange entry={record} />,
    },
    {
      title: 'Feedback Comment',
      dataIndex: 'comment',
      key: 'comment',
      ellipsis: true,
      render: (comment: string) => (
        <span className="text-xs italic text-slate-500 dark:text-slate-400 block truncate" title={comment || ''}>
          {comment ? `"${comment}"` : '—'}
        </span>
      )
    }
  ];

  // Chronological view: events grouped under the day they happened, newest first.
  // A table is good for filtering and export; a timeline is how you actually read
  // "what happened to this agenda, in order".
  const byDay = useMemo(() => {
    const groups = new Map<string, AuditLogEntry[]>();
    filteredHistory.forEach(e => {
      const key = e.timestamp.slice(0, 10);
      const list = groups.get(key);
      if (list) list.push(e);
      else groups.set(key, [e]);
    });
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [filteredHistory]);

  const dayLabel = (ymd: string) => {
    const d = new Date(`${ymd}T00:00:00`);
    if (Number.isNaN(d.getTime())) return ymd;
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  };
  const timeLabel = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">History</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">
            Every creation, edit, submission, decision and publication — with who acted, when, what
            changed, and why.
          </p>
          {/* Says plainly how wide this log is. Previously it silently showed every
              department to everyone; now it is scoped, so the scope must be visible. */}
          <p className="text-xs m-0 mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide">
              {scopeLabel(permissions?.data_scope)}
            </span>
            <span className="text-slate-500 dark:text-slate-400">{scopeDescription(permissions?.data_scope)}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <Segmented
            value={view}
            onChange={(v) => setView(v as 'table' | 'timeline')}
            options={[
              { label: 'Table', value: 'table', icon: <TableOutlined /> },
              { label: 'Timeline', value: 'timeline', icon: <HistoryOutlined /> },
            ]}
          />
          <Button icon={<DownloadOutlined />} type="primary" onClick={handleExportCsv} disabled={filteredHistory.length === 0}>
            Export CSV Log
          </Button>
        </div>
      </div>

      {/* Filter panel */}
      <Card variant="borderless" className="shadow-sm">
        <div className="filter-fields">
          <div className="flex items-center justify-between mb-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              <FilterOutlined className="text-indigo-500" /> Filters
              {activeFilterCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-indigo-500 text-white text-[10px] font-bold normal-case">
                  {activeFilterCount}
                </span>
              )}
            </span>
            {activeFilterCount > 0 && (
              <Button type="link" size="small" className="!text-xs !px-0" onClick={clearFilters}>Clear all</Button>
            )}
          </div>
          <Row gutter={[16, 16]} align="middle">
            <Col xs={24} sm={spansDepartments ? 8 : 12}>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Search Keywords</span>
              <Input
                className={searchText ? 'filter-active' : ''}
                prefix={<SearchOutlined className="text-indigo-400" />}
                placeholder="Search agenda title or executive..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                allowClear
              />
            </Col>
            <Col xs={24} sm={spansDepartments ? 8 : 12}>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Action Type</span>
              <Select
                value={filterAction}
                onChange={setFilterAction}
                className={`w-full ${filterAction !== 'All' ? 'filter-active' : ''}`}
              >
                <Select.Option value="All">All Actions</Select.Option>
                {ALL_ACTIONS.map(a => (
                  <Select.Option key={a} value={a}>{a}</Select.Option>
                ))}
              </Select>
            </Col>
            {/* Only where there is a choice to make. The options come from the log
                itself, so every one of them can return rows. */}
            {spansDepartments && (
              <Col xs={24} sm={8}>
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Sponsoring Department</span>
                <Select
                  value={filterDept}
                  onChange={setFilterDept}
                  className={`w-full ${filterDept !== 'All' ? 'filter-active' : ''}`}
                >
                  <Select.Option value="All">All Departments</Select.Option>
                  {departmentsInLog.map(name => (
                    <Select.Option key={name} value={name}>{name}</Select.Option>
                  ))}
                </Select>
              </Col>
            )}
          </Row>
        </div>
      </Card>

      <Card variant="borderless" className="shadow-sm">
        <style>{`
          /* Column headings stay on one line; a heading too wide for its column is
             cut with an ellipsis rather than wrapping the header row to two lines. */
          .audit-table .ant-table-thead > tr > th {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
        `}</style>
        {view === 'table' ? (
          <ResponsiveTable<AuditLogEntry>
            columns={columns}
            dataSource={filteredHistory}
            rowKey="id"
            loading={loading}
            pageSize={15}
            scrollX={1450}
            tableClassName="audit-table"
            emptyText="No audit events matching criteria."
            renderCard={(e) => (
              <>
                {/* The decision and what it was about lead — on a phone those are
                    what the reader scans for; the who/when detail follows. */}
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-xs text-slate-800 dark:text-slate-200 break-words min-w-0">
                    {e.agendaTitle}
                  </span>
                  <span
                    className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap"
                    style={{ background: `${ACTION_COLOR[e.action] || '#94a3b8'}1f`, color: ACTION_COLOR[e.action] || '#64748b' }}
                  >
                    {e.action}
                  </span>
                </div>
                <div className="mt-2 space-y-1">
                  <CardField label="When"><CalendarOutlined className="mr-1" />{e.date}</CardField>
                  <CardField label="By">
                    {e.user}{e.role ? <span className="text-slate-400 dark:text-slate-500"> · {e.role}</span> : null}
                  </CardField>
                  {e.stageName && <CardField label="Stage">{e.stageName}</CardField>}
                  <CardField label="Status"><StatusChange entry={e} /></CardField>
                  {spansDepartments && e.departmentName && <CardField label="Dept">{e.departmentName}</CardField>}
                </div>
                {e.comment && (
                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs italic text-slate-500 dark:text-slate-400 break-words">
                    &ldquo;{e.comment}&rdquo;
                  </div>
                )}
              </>
            )}
          />
        ) : byDay.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No audit events matching criteria." />
        ) : (
          <div className="space-y-6">
            {byDay.map(([day, events]) => (
              <div key={day}>
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">{dayLabel(day)}</span>
                  <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 whitespace-nowrap">
                    {events.length} event{events.length === 1 ? '' : 's'}
                  </span>
                  <span className="h-px bg-slate-100 dark:bg-slate-800 flex-1" />
                </div>
                <div className="space-y-3 sm:pl-2">
                  {events.map(e => {
                    const color = ACTION_COLOR[e.action] || '#94a3b8';
                    return (
                      <div key={e.id} className="flex gap-3">
                        {/* Rail: a coloured node per event, so scanning down the day
                            reads as a sequence rather than a stack of rows. */}
                        <div className="flex flex-col items-center shrink-0 pt-1">
                          <span className="w-2.5 h-2.5 rounded-full ring-4" style={{ background: color, ['--tw-ring-color' as string]: `${color}1f` }} />
                          <span className="flex-1 w-px bg-slate-100 dark:bg-slate-800 mt-1" />
                        </div>
                        <div className="min-w-0 flex-1 pb-1">
                          <div className="text-xs text-slate-700 dark:text-slate-200 leading-snug break-words">
                            <span className="font-semibold">{e.user}</span>
                            {e.role && <span className="text-slate-400 dark:text-slate-500"> ({e.role})</span>}
                            {' '}{actionPhrase(e.action)}{' '}
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">{e.agendaTitle}</span>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap mt-1">
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap tabular-nums">
                              {timeLabel(e.timestamp)}
                            </span>
                            {e.stageName && (
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 rounded px-1.5 py-0.5 whitespace-nowrap">
                                {e.stageName}
                              </span>
                            )}
                            <StatusChange entry={e} />
                            {spansDepartments && e.departmentName && (
                              <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate">{e.departmentName}</span>
                            )}
                          </div>
                          {e.comment && (
                            <div
                              className="mt-1.5 text-[11px] italic leading-snug text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border-l-2 rounded-r px-2 py-1 break-words"
                              style={{ borderColor: color }}
                            >
                              &ldquo;{e.comment}&rdquo;
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
