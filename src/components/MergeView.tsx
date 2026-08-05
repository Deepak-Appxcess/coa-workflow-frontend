"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Card,
  Button,
  Tag,
  Row,
  Col,
  Input,
  DatePicker,
  Select,
  Segmented,
  Checkbox,
  Divider,
  Empty,
  Popconfirm,
  Space,
  App,
} from 'antd';
import {
  PlusOutlined,
  ArrowLeftOutlined,
  FilePdfOutlined,
  SendOutlined,
  CheckCircleOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  HolderOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { ResponsiveTable, CardField } from './ResponsiveTable';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { useApp } from '../context/AppContext';
import {
  mergeApi,
  downloadAuthedPdf,
  ApiMergeSummary,
  ApiMergeDetail,
  ApiAgendaSummary,
  MergeIncludeMode,
  MergeItemInput,
} from '../lib/services';
import { ApiError } from '../lib/api';
import { ScheduleManager } from './ScheduleManager';

interface SelectedItem {
  agenda_item_id: number;
  include_mode: MergeIncludeMode;
  title: string;
  department_name: string | null;
}

const statusColor = (status: string): string => {
  if (status === 'Under Review') return 'warning';
  if (status === 'Approved') return 'success';
  if (status === 'Rejected') return 'error';
  if (status === 'Published') return 'processing';
  return 'default';
};

export const MergeView: React.FC = () => {
  const { templates } = useApp();
  const { message } = App.useApp();

  const [merges, setMerges] = useState<ApiMergeSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  // Editor state (null editor = list view).
  const [editorOpen, setEditorOpen] = useState(false);
  const [current, setCurrent] = useState<ApiMergeDetail | null>(null);
  const [title, setTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState<Dayjs | null>(null);
  const [coverTemplateId, setCoverTemplateId] = useState<number | undefined>();
  const [coverNote, setCoverNote] = useState('');
  const [selected, setSelected] = useState<SelectedItem[]>([]);
  const [candidates, setCandidates] = useState<ApiAgendaSummary[]>([]);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const status = current?.status ?? 'Draft';
  const editable = !current || status === 'Draft' || status === 'Rejected';

  const loadMerges = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await mergeApi.list();
      setMerges(res.items);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to load merged agendas');
    } finally {
      setLoadingList(false);
    }
  }, [message]);

  const loadCandidates = useCallback(async () => {
    try {
      const res = await mergeApi.candidates();
      setCandidates(res.items);
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    loadMerges();
  }, [loadMerges]);

  const resetEditor = () => {
    setCurrent(null);
    setTitle('');
    setMeetingDate(null);
    setCoverTemplateId(undefined);
    setCoverNote('');
    setSelected([]);
  };

  const openNew = () => {
    resetEditor();
    setEditorOpen(true);
    loadCandidates();
  };

  const hydrate = (detail: ApiMergeDetail) => {
    setCurrent(detail);
    setTitle(detail.title);
    setMeetingDate(detail.meeting_date ? dayjs(detail.meeting_date) : null);
    setCoverTemplateId(detail.cover_template_id ?? undefined);
    setCoverNote(detail.cover_note ?? '');
    setSelected(
      [...detail.items]
        .sort((a, b) => a.position - b.position)
        .map((it) => ({
          agenda_item_id: it.agenda_item_id,
          include_mode: it.include_mode,
          title: it.agenda_title,
          department_name: it.department_name,
        }))
    );
  };

  const openMerge = async (id: number) => {
    try {
      const detail = await mergeApi.get(id);
      hydrate(detail);
      setEditorOpen(true);
      loadCandidates();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to open merged agenda');
    }
  };

  const selectedIds = useMemo(() => new Set(selected.map((s) => s.agenda_item_id)), [selected]);

  const toggleCandidate = (c: ApiAgendaSummary, checked: boolean) => {
    setSelected((prev) => {
      if (checked) {
        if (prev.some((p) => p.agenda_item_id === c.id)) return prev;
        return [
          ...prev,
          {
            agenda_item_id: c.id,
            include_mode: 'Content' as MergeIncludeMode,
            title: c.title,
            department_name: c.department_name,
          },
        ];
      }
      return prev.filter((p) => p.agenda_item_id !== c.id);
    });
  };

  const removeSelected = (agendaId: number) => {
    setSelected((prev) => prev.filter((p) => p.agenda_item_id !== agendaId));
  };

  const setMode = (agendaId: number, mode: MergeIncludeMode) => {
    setSelected((prev) =>
      prev.map((p) => (p.agenda_item_id === agendaId ? { ...p, include_mode: mode } : p))
    );
  };

  const reorder = (from: number, to: number) => {
    if (from === to) return;
    setSelected((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const buildItems = (): MergeItemInput[] =>
    selected.map((s, idx) => ({
      agenda_item_id: s.agenda_item_id,
      include_mode: s.include_mode,
      position: idx,
    }));

  const save = async (): Promise<ApiMergeDetail | null> => {
    if (!title.trim()) {
      message.warning('Enter a title');
      return null;
    }
    if (!selected.length) {
      message.warning('Select at least one agenda');
      return null;
    }
    setSaving(true);
    try {
      const body = {
        title,
        meeting_date: meetingDate ? meetingDate.format('YYYY-MM-DD') : null,
        cover_note: coverNote || null,
        cover_template_id: coverTemplateId ?? null,
        items: buildItems(),
      };
      const detail = current
        ? await mergeApi.update(current.id, body)
        : await mergeApi.create(body);
      hydrate(detail);
      message.success('Saved');
      await loadMerges();
      return detail;
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to save');
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Ensure the merge is persisted before running an action that needs an id.
  const ensureSaved = async (): Promise<ApiMergeDetail | null> => {
    if (current) return current;
    return save();
  };

  const runAction = async (
    fn: (id: number) => Promise<ApiMergeDetail>,
    ok: string
  ) => {
    const saved = await ensureSaved();
    if (!saved) return;
    setBusy(true);
    try {
      const detail = await fn(saved.id);
      hydrate(detail);
      message.success(ok);
      await loadMerges();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const handleRender = () => runAction((id) => mergeApi.render(id), 'PDF rendered');
  const handleSubmit = () => runAction((id) => mergeApi.submit(id), 'Sent to approver');
  const handleApprove = () => runAction((id) => mergeApi.approve(id), 'Approved');
  const handlePublish = () => runAction((id) => mergeApi.publish(id), 'Published');

  const handleDownload = async () => {
    const saved = await ensureSaved();
    if (!saved) return;
    try {
      if (saved.pdf_url) {
        window.open(saved.pdf_url, '_blank');
      } else {
        await downloadAuthedPdf(`/api/merge/${saved.id}/pdf`);
      }
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to download');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await mergeApi.remove(id);
      message.success('Deleted');
      if (current?.id === id) {
        setEditorOpen(false);
        resetEditor();
      }
      await loadMerges();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to delete');
    }
  };

  // ----------------------------------------------------------------- Editor
  if (editorOpen) {
    return (
      <div className="space-y-6 animate-fadeIn">
        <div className="flex items-center justify-between">
          <Button icon={<ArrowLeftOutlined />} onClick={() => { setEditorOpen(false); resetEditor(); }}>
            Back to Merged Agenda Items
          </Button>
          <div className="flex items-center gap-2">
            {current && (
              <Tag color={statusColor(status)} className="text-sm py-1 px-3 font-semibold">{status}</Tag>
            )}
            {current && (
              <Popconfirm title="Delete this merged agenda?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => handleDelete(current.id)}>
                <Button danger icon={<DeleteOutlined />}>Delete</Button>
              </Popconfirm>
            )}
          </div>
        </div>

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={16}>
            <Card title="Master Agenda Details" variant="borderless" className="shadow-sm">
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Title</label>
                  <Input value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Regular Meeting of the City Council" />
                </div>
                <Row gutter={12}>
                  <Col xs={24} md={12}>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Meeting Date</label>
                    <DatePicker className="w-full" value={meetingDate} disabled={!editable} onChange={(v) => setMeetingDate(v)} />
                  </Col>
                  <Col xs={24} md={12}>
                    <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Cover Template (optional)</label>
                    <Select
                      className="w-full"
                      allowClear
                      disabled={!editable}
                      value={coverTemplateId}
                      onChange={(v) => setCoverTemplateId(v)}
                      placeholder="Default cover"
                      options={templates.map((t) => ({ value: Number(t.id), label: t.name }))}
                    />
                  </Col>
                </Row>
                <div>
                  <label className="text-xs font-semibold text-slate-500 dark:text-slate-400 block mb-1">Cover Note (optional)</label>
                  <Input.TextArea rows={2} value={coverNote} disabled={!editable} onChange={(e) => setCoverNote(e.target.value)} placeholder="Intro shown on the cover page" />
                </div>
              </div>

              <Divider titlePlacement="left">Included Agendas ({selected.length})</Divider>
              {selected.length === 0 ? (
                <Empty description="No agendas selected yet" image={Empty.PRESENTED_IMAGE_SIMPLE} />
              ) : (
                <div className="space-y-2">
                  {selected.map((s, idx) => (
                    <div
                      key={s.agenda_item_id}
                      draggable={editable}
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null) reorder(dragIndex, idx);
                        setDragIndex(null);
                      }}
                      className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                    >
                      <span className="text-slate-400 dark:text-slate-400 cursor-move"><HolderOutlined /></span>
                      <span className="text-xs font-bold text-slate-400 dark:text-slate-400 w-5">{idx + 1}.</span>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-sm truncate text-slate-800 dark:text-slate-200">{s.title}</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-400">{s.department_name || '—'}</div>
                      </div>
                      <Segmented
                        size="small"
                        disabled={!editable}
                        value={s.include_mode}
                        onChange={(v) => setMode(s.agenda_item_id, v as MergeIncludeMode)}
                        options={['Content', 'Attachment']}
                      />
                      {editable && (
                        <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => removeSelected(s.agenda_item_id)} />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {editable && (
                <>
                  <Divider titlePlacement="left">Approved Agendas to Include</Divider>
                  <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
                    {candidates.length === 0 && (
                      <div className="text-xs text-slate-400 dark:text-slate-400 py-4 text-center">No approved agendas available.</div>
                    )}
                    {candidates.map((c) => (
                      <div key={c.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-900">
                        <Checkbox
                          checked={selectedIds.has(c.id)}
                          onChange={(e) => toggleCandidate(c, e.target.checked)}
                        />
                        <div
                          className="flex-1 min-w-0 cursor-pointer"
                          onClick={() => toggleCandidate(c, !selectedIds.has(c.id))}
                        >
                          <div className="text-sm truncate text-slate-700 dark:text-slate-300">{c.title}</div>
                          <div className="text-[11px] text-slate-400 dark:text-slate-400">{c.department_name || '—'}</div>
                        </div>
                        <Tag color={statusColor(c.status)}>{c.status}</Tag>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Card>
          </Col>

          <Col xs={24} lg={8}>
            <div className="space-y-6">
              <Card title="Actions" variant="borderless" className="shadow-md ring-1 ring-indigo-200 dark:ring-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/20">
                <div className="space-y-2">
                  {editable && (
                    <Button type="primary" block loading={saving} onClick={save}>Save</Button>
                  )}
                  <Button block icon={<ReloadOutlined />} loading={busy} onClick={handleRender}>Render PDF</Button>
                  <Button block icon={<FilePdfOutlined />} onClick={handleDownload}>Download / Preview PDF</Button>
                  {(status === 'Draft' || status === 'Rejected') && (
                    <Button block type="primary" icon={<SendOutlined />} loading={busy} onClick={handleSubmit} className="bg-amber-600 hover:bg-amber-500 border-none">Send to Approver</Button>
                  )}
                  {status === 'Under Review' && (
                    <Button block type="primary" icon={<CheckCircleOutlined />} loading={busy} onClick={handleApprove} className="bg-emerald-600 hover:bg-emerald-500 border-none">Approve</Button>
                  )}
                  {(status === 'Approved' || status === 'Under Review') && (
                    <Button block type="primary" icon={<CloudUploadOutlined />} loading={busy} onClick={handlePublish} className="bg-indigo-600 hover:bg-indigo-500 border-none">Publish</Button>
                  )}
                </div>
              </Card>

              {current && (
                <div className="mt-4">
                  <ScheduleManager targetType="Merge" targetId={current.id} actions={['Publish', 'Reminder']} />
                </div>
              )}
            </div>
          </Col>
        </Row>
      </div>
    );
  }

  // ----------------------------------------------------------------- List
  // One implementation of the row controls for the table and the mobile cards.
  const mergeActions = (row: ApiMergeSummary) => (
    <Space>
      <Button type="link" className="!px-0" onClick={() => openMerge(row.id)}>Open</Button>
      <Popconfirm title="Delete this merged agenda?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => handleDelete(row.id)}>
        <Button type="text" danger icon={<DeleteOutlined />} title="Delete" />
      </Popconfirm>
    </Space>
  );

  const columns = [
    { title: 'Title', dataIndex: 'title', key: 'title', render: (t: string) => <span className="font-semibold text-slate-800 dark:text-slate-200">{t}</span> },
    { title: 'Meeting Date', dataIndex: 'meeting_date', key: 'meeting_date', render: (d: string | null) => d || '—' },
    { title: 'Agendas', dataIndex: 'item_count', key: 'item_count' },
    { title: 'Status', dataIndex: 'status', key: 'status', render: (s: string) => <Tag color={statusColor(s)}>{s}</Tag> },
    {
      title: 'PDF', dataIndex: 'has_pdf', key: 'has_pdf',
      render: (has: boolean, row: ApiMergeSummary) =>
        has ? <Button type="link" size="small" icon={<FilePdfOutlined />} onClick={() => downloadAuthedPdf(`/api/merge/${row.id}/pdf`)}>PDF</Button> : <span className="text-slate-400 dark:text-slate-400 text-xs">—</span>,
    },
    {
      title: 'Actions', key: 'actions', width: 160,
      render: (_: unknown, row: ApiMergeSummary) => mergeActions(row),
    },
  ];

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Merged Agenda Items</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">Combine approved department agendas into one master agenda packet, then send to the approver and publish.</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openNew}>New Merged Agenda</Button>
      </div>

      <Card variant="borderless" className="shadow-sm">
        <ResponsiveTable<ApiMergeSummary>
          columns={columns}
          dataSource={merges}
          rowKey="id"
          loading={loadingList}
          pageSize={10}
          scrollX={860}
          emptyText="No merged agendas yet."
          renderCard={(m) => (
            <>
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-slate-800 dark:text-slate-200 break-words min-w-0">{m.title}</span>
                <Tag color={statusColor(m.status)} className="!mr-0 shrink-0">{m.status}</Tag>
              </div>
              <div className="mt-2 space-y-1">
                <CardField label="Meeting">{m.meeting_date || '—'}</CardField>
                <CardField label="Agendas">{m.item_count}</CardField>
              </div>
              <div className="mt-1 -ml-1 flex flex-wrap items-center gap-x-1">
                {mergeActions(m)}
                {m.has_pdf && (
                  <Button type="link" size="small" icon={<FilePdfOutlined />} onClick={() => downloadAuthedPdf(`/api/merge/${m.id}/pdf`)}>
                    PDF
                  </Button>
                )}
              </div>
            </>
          )}
        />
      </Card>
    </div>
  );
};
