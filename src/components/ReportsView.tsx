"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { Card, Tag, Select, Input, Button, Row, Col, App } from 'antd';
import { ResponsiveTable, CardField } from './ResponsiveTable';
import { DownloadOutlined, CalendarOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons';
import { useApp } from '../context/AppContext';
import { agendaApi } from '../lib/services';
import { auditEntryAdapter } from '../lib/adapters';
import { AuditLogEntry } from '../data/mockData';
import { ApiError } from '../lib/api';

// Shared by the table column and the mobile card so an action reads the same
// colour in both views.
const actionColor = (action: string) =>
  action === 'Approved' ? 'green'
  : action === 'Published' ? 'geekblue'
  : action === 'Rejected' ? 'red'
  : action === 'Changes Requested' ? 'orange'
  : action === 'Submitted' ? 'cyan'
  : action === 'Advanced' ? 'blue'
  : 'default';

export const ReportsView: React.FC = () => {
  const { departments } = useApp();
  const { message } = App.useApp();
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState<string>('All');
  const [filterDept, setFilterDept] = useState<string>('All');
  const [searchText, setSearchText] = useState('');

  const activeFilterCount = [searchText, filterAction !== 'All', filterDept !== 'All'].filter(Boolean).length;
  const clearFilters = () => {
    setSearchText('');
    setFilterAction('All');
    setFilterDept('All');
  };

  // Audit history is not part of the agenda summary list (it's empty there), so
  // we load the dedicated cross-agenda audit feed from the API.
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

  const filteredHistory = useMemo(
    () =>
      entries.filter(item => {
        const actionMatch = filterAction === 'All' || item.action === filterAction;
        const deptMatch = filterDept === 'All' || item.departmentName === filterDept;
        const q = searchText.toLowerCase();
        const textMatch =
          item.agendaTitle.toLowerCase().includes(q) || item.user.toLowerCase().includes(q);
        return actionMatch && deptMatch && textMatch;
      }),
    [entries, filterAction, filterDept, searchText]
  );

  const handleExportCsv = () => {
    if (filteredHistory.length === 0) {
      message.info('No audit events to export.');
      return;
    }
    const headers = ['Date', 'Agenda Title', 'Department', 'Executive', 'Role', 'Action', 'Comment'];
    const esc = (v: string) => `"${(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredHistory.map(h =>
      [h.date, h.agendaTitle, h.departmentName, h.user, h.role, h.action, h.comment || ''].map(esc).join(',')
    );
    const csv = [headers.map(esc).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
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
    {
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
    },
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
      width: 150,
      ellipsis: true,
      render: (action: string) => <Tag color={actionColor(action)}>{action}</Tag>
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

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">History</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">Full activity history — every approval, rejection, and publication across municipal agenda items.</p>
        </div>
        <Button icon={<DownloadOutlined />} type="primary" onClick={handleExportCsv} disabled={filteredHistory.length === 0}>
          Export CSV Log
        </Button>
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
            <Col xs={24} sm={8}>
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
            <Col xs={24} sm={8}>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Action Type</span>
              <Select
                value={filterAction}
                onChange={setFilterAction}
                className={`w-full ${filterAction !== 'All' ? 'filter-active' : ''}`}
              >
                <Select.Option value="All">All Actions</Select.Option>
                <Select.Option value="Created">Created</Select.Option>
                <Select.Option value="Submitted">Submitted</Select.Option>
                <Select.Option value="Approved">Approved</Select.Option>
                <Select.Option value="Rejected">Rejected</Select.Option>
                <Select.Option value="Changes Requested">Changes Requested</Select.Option>
                <Select.Option value="Advanced">Advanced</Select.Option>
                <Select.Option value="Published">Published</Select.Option>
              </Select>
            </Col>
            <Col xs={24} sm={8}>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">Sponsoring Department</span>
              <Select
                value={filterDept}
                onChange={setFilterDept}
                className={`w-full ${filterDept !== 'All' ? 'filter-active' : ''}`}
              >
                <Select.Option value="All">All Departments</Select.Option>
                {departments.map(d => (
                  <Select.Option key={d.id} value={d.name}>{d.name}</Select.Option>
                ))}
              </Select>
            </Col>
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
        <ResponsiveTable<AuditLogEntry>
          columns={columns}
          dataSource={filteredHistory}
          rowKey="id"
          loading={loading}
          pageSize={15}
          scrollX={1150}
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
                <Tag color={actionColor(e.action)} className="!mr-0 shrink-0">{e.action}</Tag>
              </div>
              <div className="mt-2 space-y-1">
                <CardField label="When"><CalendarOutlined className="mr-1" />{e.date}</CardField>
                <CardField label="By">
                  {e.user}{e.role ? <span className="text-slate-400 dark:text-slate-500"> · {e.role}</span> : null}
                </CardField>
                {e.departmentName && <CardField label="Dept">{e.departmentName}</CardField>}
              </div>
              {e.comment && (
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs italic text-slate-500 dark:text-slate-400 break-words">
                  &ldquo;{e.comment}&rdquo;
                </div>
              )}
            </>
          )}
        />
      </Card>
    </div>
  );
};
