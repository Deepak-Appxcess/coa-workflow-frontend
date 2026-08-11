"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { Card, Button, Tag, Row, Col, Modal, Form, Input, Select, DatePicker, App, Empty, Space, Popconfirm, Spin } from 'antd';
import {
  PlusOutlined,
  CheckOutlined,
  CloseOutlined,
  CalendarOutlined,
  TeamOutlined,
  DeleteOutlined,
  BankOutlined,
} from '@ant-design/icons';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { can } from '../lib/rbac';
import { meetingApi, ApiMeeting, MeetingDeptStatus } from '../lib/services';
import { ApiError } from '../lib/api';

const deptStatusColor = (s: MeetingDeptStatus) => (s === 'Approved' ? 'green' : s === 'Declined' ? 'red' : 'gold');
const meetingStatusColor = (s: string) => (s === 'Open' ? 'processing' : s === 'Closed' ? 'default' : 'warning');

export const MeetingsView: React.FC = () => {
  const { departments } = useApp();
  const { user, permissions } = useAuth();
  const { message } = App.useApp();

  // Scheduling and cancelling meetings is one capability, checked by the API on
  // every write here — read it from the envelope rather than re-deriving it from
  // role names, which is how the two drifted apart in the first place.
  const canManage = can(permissions, 'meeting.manage');
  const myDeptId = (user as { department_id?: number | string } | null)?.department_id;

  const [meetings, setMeetings] = useState<ApiMeeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyRow, setBusyRow] = useState<number | null>(null);
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      setMeetings(await meetingApi.list());
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : 'Failed to load meetings');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const handleCreate = async (values: { title: string; meetingType?: string; date?: { format: (f: string) => string }; note?: string; departmentIds?: string[] }) => {
    setSaving(true);
    try {
      await meetingApi.create({
        title: values.title,
        meeting_type: values.meetingType || null,
        meeting_date: values.date ? values.date.format('YYYY-MM-DD') : null,
        note: values.note || null,
        department_ids: (values.departmentIds || []).map(Number),
      });
      message.success('Meeting scheduled and departments invited');
      setModalOpen(false);
      form.resetFields();
      await load();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : 'Failed to schedule meeting');
    } finally {
      setSaving(false);
    }
  };

  const decide = async (meetingId: number, rowId: number, deptId: number, kind: 'approve' | 'decline') => {
    setBusyRow(rowId);
    try {
      const updated = kind === 'approve'
        ? await meetingApi.approve(meetingId, deptId)
        : await meetingApi.decline(meetingId, deptId);
      setMeetings(prev => prev.map(m => (m.id === meetingId ? updated : m)));
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : 'Action failed');
    } finally {
      setBusyRow(null);
    }
  };

  const removeMeeting = async (id: number) => {
    try {
      await meetingApi.remove(id);
      message.success('Meeting removed');
      await load();
    } catch (e) {
      message.error(e instanceof ApiError ? e.message : 'Failed to remove meeting');
    }
  };

  const canDecideDept = (deptId: number) => canManage || String(myDeptId) === String(deptId);

  // Invitations still awaiting THIS user's department — the "how do I know" signal.
  const myPending = useMemo(() => {
    if (!myDeptId) return [] as { meeting: ApiMeeting; deptRowId: number; deptId: number }[];
    const out: { meeting: ApiMeeting; deptRowId: number; deptId: number }[] = [];
    meetings.forEach(m => m.departments.forEach(d => {
      if (d.status === 'Invited' && String(d.department_id) === String(myDeptId)) {
        out.push({ meeting: m, deptRowId: d.id, deptId: d.department_id });
      }
    }));
    return out;
  }, [meetings, myDeptId]);

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Meetings</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">
            Schedule a meeting, invite departments, and track which have approved to submit their agendas.
          </p>
        </div>
        {canManage && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>Schedule Meeting</Button>
        )}
      </div>

      {myPending.length > 0 && (
        <Card
          variant="borderless"
          className="shadow-sm border-l-4 border-l-amber-500 dark:bg-slate-900"
          styles={{ body: { padding: 16 } }}
        >
          <div className="text-sm font-bold text-amber-700 dark:text-amber-300 mb-2">
            Awaiting your department&apos;s approval ({myPending.length})
          </div>
          <div className="space-y-2">
            {myPending.map(({ meeting, deptRowId, deptId }) => (
              <div key={deptRowId} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-100 dark:border-amber-500/20">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate text-slate-800 dark:text-slate-100">{meeting.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                    {meeting.meeting_type && <span>{meeting.meeting_type}</span>}
                    {meeting.meeting_date && <span className="inline-flex items-center gap-1"><CalendarOutlined /> {meeting.meeting_date}</span>}
                  </div>
                </div>
                <Space size={4}>
                  <Button size="small" type="primary" ghost icon={<CheckOutlined />} loading={busyRow === deptRowId} onClick={() => decide(meeting.id, deptRowId, deptId, 'approve')}>Approve</Button>
                  <Button size="small" danger icon={<CloseOutlined />} loading={busyRow === deptRowId} onClick={() => decide(meeting.id, deptRowId, deptId, 'decline')}>Decline</Button>
                </Space>
              </div>
            ))}
          </div>
        </Card>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><Spin /></div>
      ) : meetings.length === 0 ? (
        <Card variant="borderless" className="shadow-sm">
          <Empty description={<span className="text-slate-500 dark:text-slate-400">No meetings scheduled yet</span>} />
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {meetings.map(m => {
            const approved = m.departments.filter(d => d.status === 'Approved').length;
            return (
              <Col key={m.id} xs={24} lg={12}>
                <Card
                  variant="borderless"
                  className="shadow-sm h-full"
                  title={
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <BankOutlined className="text-indigo-500" />
                        <span className="font-semibold truncate text-slate-800 dark:text-slate-100">{m.title}</span>
                      </span>
                      <Tag color={meetingStatusColor(m.status)} className="!m-0">{m.status}</Tag>
                    </div>
                  }
                  extra={canManage && (
                    <Popconfirm title="Remove this meeting?" okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => removeMeeting(m.id)}>
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
                    {m.meeting_type && <Tag color={m.meeting_type === 'Planning Commission' ? 'geekblue' : 'volcano'}>{m.meeting_type}</Tag>}
                    {m.meeting_date && <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1"><CalendarOutlined /> {m.meeting_date}</span>}
                    <span className="text-slate-400 dark:text-slate-500 inline-flex items-center gap-1"><TeamOutlined /> {approved}/{m.departments.length} approved</span>
                  </div>
                  {m.note && <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">{m.note}</p>}

                  <div className="space-y-2">
                    {m.departments.length === 0 ? (
                      <div className="text-xs text-slate-400 dark:text-slate-500 italic">No departments invited.</div>
                    ) : m.departments.map(d => (
                      <div key={d.id} className="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span className="text-sm font-medium truncate text-slate-700 dark:text-slate-200">
                          {d.department_name || `Dept #${d.department_id}`}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <Tag color={deptStatusColor(d.status)} className="!m-0">{d.status}</Tag>
                          {d.status === 'Invited' && canDecideDept(d.department_id) && (
                            <Space size={4}>
                              <Button size="small" type="primary" ghost icon={<CheckOutlined />} loading={busyRow === d.id} onClick={() => decide(m.id, d.id, d.department_id, 'approve')}>Approve</Button>
                              <Button size="small" danger icon={<CloseOutlined />} loading={busyRow === d.id} onClick={() => decide(m.id, d.id, d.department_id, 'decline')}>Decline</Button>
                            </Space>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              </Col>
            );
          })}
        </Row>
      )}

      <Modal
        title="Schedule a Meeting"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText="Schedule & Invite"
        confirmLoading={saving}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} className="pt-2">
          <Form.Item name="title" label="Meeting Title" rules={[{ required: true, message: 'Enter a meeting title' }]}>
            <Input placeholder="e.g. Regular Meeting of the City Council" />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="meetingType" label="Meeting Body">
                <Select allowClear placeholder="City Council / Planning Commission"
                  options={[
                    { value: 'City Council', label: 'City Council' },
                    { value: 'Planning Commission', label: 'Planning Commission' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="date" label="Meeting Date">
                <DatePicker className="w-full" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="departmentIds" label="Invite Departments" rules={[{ required: true, message: 'Invite at least one department' }]}>
            <Select mode="multiple" placeholder="Select departments to invite"
              options={departments.map(d => ({ value: d.id, label: d.name }))} />
          </Form.Item>
          <Form.Item name="note" label="Note (optional)">
            <Input.TextArea rows={2} placeholder="Anything the departments should know…" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
