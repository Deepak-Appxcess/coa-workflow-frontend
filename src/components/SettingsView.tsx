"use client";

import React, { useEffect, useState, useCallback } from 'react';
import { Card, Tabs, Switch, Button, Table, Tag, Divider, Row, Col, App, Skeleton, Alert } from 'antd';
import {
  LockOutlined,
  BellOutlined,
  SlidersOutlined,
  CheckOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { useAuth } from '../context/AuthContext';
import { settingsApi, ApiOrgSettings } from '../lib/services';
import { ApiError } from '../lib/api';

type EditableSettings = Omit<ApiOrgSettings, 'updated_at'>;

const SETTING_DEFAULTS: EditableSettings = {
  notify_submitted: true,
  notify_rejected: true,
  notify_published: false,
  notify_workflow_created: true,
  portal_sync: true,
  pdf_archiving: true,
};

// The app's real roles. Capabilities mirror the backend rules (routers/services);
// stage actions additionally require being assigned to the workflow stage.
const ROLE_COLUMNS = [
  { key: 'superAdmin', label: 'Super Admin' },
  { key: 'admin', label: 'Admin' },
  { key: 'deptAdmin', label: 'Dept Admin' },
  { key: 'cityClerk', label: 'City Clerk' },
  { key: 'creator', label: 'Creator' },
  { key: 'reviewerApprover', label: 'Reviewer / Approver' },
  { key: 'viewer', label: 'Viewer' },
] as const;

type RoleKey = (typeof ROLE_COLUMNS)[number]['key'];
type PermissionRow = { key: string; action: string; note?: string } & Record<RoleKey, boolean>;

// Mirrors the capability matrix in `lib/rbac.ts`, which itself mirrors
// `app/core/rbac.py`. If you change a capability, change it in all three — the
// server is the one that enforces; these two are what the UI and this page show.
const PERMISSIONS: PermissionRow[] = [
  { key: 'create', action: 'Create & edit agenda drafts', superAdmin: true, admin: true, deptAdmin: true, cityClerk: true, creator: true, reviewerApprover: false, viewer: false },
  // Every tick here is conditional: authorization is per stage, so any of these
  // roles can review only where that stage names them. Only Super Admin bypasses it.
  { key: 'review', action: 'Review, approve & reject stages', note: 'only where the workflow stage assigns them — a role never grants this on its own', superAdmin: true, admin: true, deptAdmin: true, cityClerk: true, creator: false, reviewerApprover: true, viewer: false },
  { key: 'publish', action: 'Publish to the public record', superAdmin: true, admin: true, deptAdmin: true, cityClerk: false, creator: false, reviewerApprover: false, viewer: false },
  { key: 'templates', action: 'Manage templates & workflows', superAdmin: true, admin: true, deptAdmin: true, cityClerk: false, creator: false, reviewerApprover: false, viewer: false },
  { key: 'members', action: 'Manage department members', note: 'Dept Admin: own department only', superAdmin: true, admin: true, deptAdmin: true, cityClerk: false, creator: false, reviewerApprover: false, viewer: false },
  { key: 'departments', action: 'Create departments', superAdmin: true, admin: false, deptAdmin: false, cityClerk: false, creator: false, reviewerApprover: false, viewer: false },
  { key: 'settings', action: 'Change global settings (this page)', superAdmin: true, admin: true, deptAdmin: false, cityClerk: false, creator: false, reviewerApprover: false, viewer: false },
  { key: 'merge', action: 'Compile merged master agendas', superAdmin: true, admin: true, deptAdmin: false, cityClerk: true, creator: false, reviewerApprover: false, viewer: false },
  { key: 'view', action: 'View agendas, history & reports', note: 'everyone — but scoped: see the row below', superAdmin: true, admin: true, deptAdmin: true, cityClerk: true, creator: true, reviewerApprover: true, viewer: true },
  { key: 'scope', action: 'See every department’s agendas & history', note: 'others see only their department, or only what they authored / were assigned', superAdmin: true, admin: true, deptAdmin: false, cityClerk: true, creator: false, reviewerApprover: false, viewer: false },
];

export const SettingsView: React.FC = () => {
  const { user } = useAuth();
  const { message } = App.useApp();
  const canEdit = !!(user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<EditableSettings>(SETTING_DEFAULTS);
  const [draft, setDraft] = useState<EditableSettings>(SETTING_DEFAULTS);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  // Left-rail tabs cramp the content on small screens, so switch them to a
  // horizontal top bar (with the panel taking the full width) under 768px.
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const dirty = (Object.keys(draft) as (keyof EditableSettings)[]).some(k => draft[k] !== saved[k]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const s = await settingsApi.get();
      const { updated_at, ...editable } = s;
      setSaved(editable);
      setDraft(editable);
      setUpdatedAt(updated_at);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const s = await settingsApi.update(draft);
      const { updated_at, ...editable } = s;
      setSaved(editable);
      setDraft(editable);
      setUpdatedAt(updated_at);
      message.success('Settings saved');
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const set = (key: keyof EditableSettings) => (checked: boolean) =>
    setDraft(prev => ({ ...prev, [key]: checked }));

  const toggleRow = (
    key: keyof EditableSettings,
    title: string,
    description: string,
  ) => (
    <Row align="middle" justify="space-between" className="py-1">
      <Col span={19}>
        <div className="font-semibold text-xs text-slate-800 dark:text-slate-200">{title}</div>
        <div className="text-[11px] text-slate-400 dark:text-slate-400">{description}</div>
      </Col>
      <Col span={5} className="text-right">
        <Switch checked={draft[key]} onChange={set(key)} disabled={!canEdit || loading} />
      </Col>
    </Row>
  );

  const check = (val: boolean) =>
    val
      ? <CheckOutlined className="text-emerald-500" />
      : <span className="text-slate-300 dark:text-slate-600">—</span>;

  const permissionsColumns = [
    {
      title: 'Action / Capability',
      dataIndex: 'action',
      key: 'action',
      width: 240,
      fixed: 'left' as const,
      render: (text: string, r: PermissionRow) => (
        <div>
          <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">{text}</span>
          {r.note && <div className="text-[10px] text-slate-400 dark:text-slate-500">{r.note}</div>}
        </div>
      ),
    },
    ...ROLE_COLUMNS.map(rc => ({
      title: rc.label,
      dataIndex: rc.key,
      key: rc.key,
      align: 'center' as const,
      width: 110,
      render: check,
    })),
  ];

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Global Administration Settings</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">
            Organizational access rules, email notification triggers, and operational defaults.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {updatedAt && (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Last saved {new Date(updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={save}
            loading={saving}
            disabled={!canEdit || !dirty}
          >
            Save changes{dirty ? ' •' : ''}
          </Button>
        </div>
      </div>

      {!canEdit && (
        <Alert
          type="info"
          showIcon
          title="Read-only view"
          description="Only Super Admins and Admins can change global settings. You can review the current configuration below."
        />
      )}

      <Card variant="borderless" className="shadow-sm">
        {loading ? (
          <Skeleton active paragraph={{ rows: 6 }} />
        ) : (
          <Tabs defaultActiveKey="notifications" tabPlacement={narrow ? 'top' : 'start'} items={[
            {
              key: 'notifications',
              label: <span><BellOutlined /> {narrow ? 'Notifications' : 'Notification Rules'}</span>,
              children: (
                <div className="space-y-5 pl-4 max-w-xl">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 m-0">Email Notifications</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 m-0">
                      Emails are sent for the events you enable here (requires SMTP to be configured on the server).
                    </p>
                  </div>
                  <div className="space-y-3">
                    {toggleRow(
                      'notify_submitted',
                      'Agenda submitted for review',
                      'Email the assigned reviewers when an agenda is submitted to their stage.',
                    )}
                    <Divider className="m-0" />
                    {toggleRow(
                      'notify_rejected',
                      'Agenda rejected / changes requested',
                      'Email the creator when their agenda is rejected or sent back for changes.',
                    )}
                    <Divider className="m-0" />
                    {toggleRow(
                      'notify_published',
                      'Agenda published',
                      'Email the creator when their agenda is published to the public record.',
                    )}
                    <Divider className="m-0" />
                    {toggleRow(
                      'notify_workflow_created',
                      'New workflow created',
                      'Email the scoped department(s) when a workflow is set up for them; org-wide workflows notify Department Admins.',
                    )}
                  </div>
                </div>
              ),
            },
            {
              key: 'general',
              label: <span><SlidersOutlined /> {narrow ? 'General' : 'General Configuration'}</span>,
              children: (
                <div className="space-y-5 pl-4 max-w-xl">
                  <div>
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 m-0">Operational Defaults</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 m-0">
                      System-wide behavior for publishing and archiving.
                    </p>
                  </div>
                  <div className="space-y-3">
                    {toggleRow(
                      'portal_sync',
                      'Government portal syncing',
                      'Publish approved agendas to the public landing page.',
                    )}
                    <Divider className="m-0" />
                    {toggleRow(
                      'pdf_archiving',
                      'PDF archiving standard (ISO 19005-1)',
                      'Generate archival PDF/A documents for published agendas.',
                    )}
                  </div>
                </div>
              ),
            },
            {
              key: 'permissions',
              label: <span><LockOutlined /> {narrow ? 'Roles' : 'Roles & Permissions'}</span>,
              children: (
                <div className="space-y-4 pl-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 m-0">Role Capabilities Matrix</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 m-0">
                        What each role can do. Stage actions also require being assigned to the workflow stage.
                      </p>
                    </div>
                    <Tag color="blue" className="text-[10px]">Informational — enforced by the server</Tag>
                  </div>
                  <Table
                    columns={permissionsColumns}
                    dataSource={PERMISSIONS}
                    pagination={false}
                    bordered
                    size="small"
                    scroll={{ x: 1000 }}
                  />
                </div>
              ),
            },
          ]} />
        )}
      </Card>
    </div>
  );
};
