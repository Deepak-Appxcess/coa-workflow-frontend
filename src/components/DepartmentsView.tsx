"use client";

import React, { useState } from 'react';
import { Card, Button, Modal, Form, Input, Select, Tag, Space, Avatar, Descriptions, Popconfirm, App } from 'antd';
import { ResponsiveTable, CardField } from './ResponsiveTable';
import { ScrollUpDown } from './ScrollUpDown';
import {
  PlusOutlined,
  ArrowLeftOutlined,
  ApartmentOutlined,
  UserOutlined,
  MailOutlined,
  EditOutlined,
  DeleteOutlined
} from '@ant-design/icons';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { Department, Member } from '../data/mockData';
import { departmentsApi, usersApi, ApiUser } from '../lib/services';
import { ApiError } from '../lib/api';

const ROLE_OPTIONS: Member['role'][] = ['Department Admin', 'Creator', 'Reviewer', 'Approver', 'Viewer'];

// Shared by the table column and the mobile card so a role reads the same colour
// in both views.
const roleTagColor = (role: Member['role']) =>
  role === 'Admin' ? 'cyan'
  : role === 'Department Admin' ? 'red'
  : role === 'Approver' ? 'green'
  : role === 'Reviewer' ? 'purple'
  : role === 'Creator' ? 'blue'
  : 'default';

export const DepartmentsView: React.FC = () => {
  const {
    departments,
    selectedDeptIdForDetail,
    setSelectedDeptIdForDetail,
    refreshData,
    loadingData
  } = useApp();
  const { user } = useAuth();
  // Only the Super Admin (system administrator) may CREATE departments.
  const isSuperAdmin = !!(user?.is_superuser || user?.role === 'Super Admin');
  // An Admin is an org-wide administrator: manages any department, but cannot create one.
  const isOrgAdmin = isSuperAdmin || user?.role === 'Admin';
  const isDeptAdmin = user?.role === 'Department Admin';
  // Member management (add/edit/remove people) is available to all admin tiers.
  const isAdmin = isOrgAdmin || isDeptAdmin;
  // Editing/deleting a department: super admins + admins may touch any department; a
  // department admin only the single department they belong to.
  const canManageDept = (dept: Department) =>
    isOrgAdmin || (isDeptAdmin && Number(dept.id) === user?.department_id);
  const { message } = App.useApp();

  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [saving, setSaving] = useState(false);
  const [deptForm] = Form.useForm();
  const [memberForm] = Form.useForm();

  // Assign-existing-members state
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [assignableUsers, setAssignableUsers] = useState<ApiUser[]>([]);
  const [assignIds, setAssignIds] = useState<number[]>([]);
  const [loadingAssignable, setLoadingAssignable] = useState(false);

  const openCreateDept = () => {
    setEditingDept(null);
    deptForm.resetFields();
    setIsDeptModalOpen(true);
  };

  const openEditDept = (dept: Department) => {
    setEditingDept(dept);
    deptForm.setFieldsValue({ name: dept.name, code: dept.code, description: dept.description });
    setIsDeptModalOpen(true);
  };

  // Create / Update Department
  const handleSaveDept = async (values: { name: string; code: string; description: string }) => {
    setSaving(true);
    try {
      if (editingDept) {
        await departmentsApi.update(Number(editingDept.id), values);
        message.success('Department updated');
      } else {
        await departmentsApi.create(values);
        message.success('Department created');
      }
      setIsDeptModalOpen(false);
      deptForm.resetFields();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to save department');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDept = async (dept: Department) => {
    try {
      await departmentsApi.remove(Number(dept.id));
      message.success('Department deleted');
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to delete department');
    }
  };

  const openAddMember = () => {
    setEditingMember(null);
    memberForm.resetFields();
    setIsMemberModalOpen(true);
  };

  const openEditMember = (member: Member) => {
    setEditingMember(member);
    const [first, ...rest] = member.name.split(' ');
    memberForm.setFieldsValue({ firstName: first, lastName: rest.join(' '), email: member.email, role: member.role });
    setIsMemberModalOpen(true);
  };

  // Create / Update Member (a user in the department)
  const handleSaveMember = async (values: { firstName: string; lastName: string; email: string; role: Member['role'] }) => {
    if (!selectedDeptIdForDetail) return;
    setSaving(true);
    try {
      if (editingMember) {
        await usersApi.update(Number(editingMember.id), {
          first_name: values.firstName,
          last_name: values.lastName,
          role: values.role,
          department_id: Number(selectedDeptIdForDetail),
        });
        message.success('Member updated');
      } else {
        await usersApi.create({
          email: values.email,
          first_name: values.firstName,
          last_name: values.lastName,
          role: values.role,
          department_id: Number(selectedDeptIdForDetail),
        });
        message.success('Member added — they can sign in with a one-time code (OTP).');
      }
      setIsMemberModalOpen(false);
      memberForm.resetFields();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to save member');
    } finally {
      setSaving(false);
    }
  };

  // Open the "assign existing" picker: load users not already in this department.
  const openAssignExisting = async () => {
    setAssignIds([]);
    setIsAssignOpen(true);
    setLoadingAssignable(true);
    try {
      const res = await usersApi.list({});
      const deptId = Number(selectedDeptIdForDetail);
      setAssignableUsers(res.items.filter((u) => u.department_id !== deptId && u.is_active));
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to load members');
    } finally {
      setLoadingAssignable(false);
    }
  };

  const handleAssignExisting = async () => {
    if (!selectedDeptIdForDetail || assignIds.length === 0) {
      setIsAssignOpen(false);
      return;
    }
    setSaving(true);
    try {
      await Promise.all(
        assignIds.map((uid) => usersApi.update(uid, { department_id: Number(selectedDeptIdForDetail) }))
      );
      message.success(`Assigned ${assignIds.length} member(s) to this department`);
      setIsAssignOpen(false);
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to assign members');
    } finally {
      setSaving(false);
    }
  };

  // Removing a member here unassigns them from the department (their account
  // stays active) — deactivating accounts lives on the Members page.
  const handleRemoveMember = async (member: Member) => {
    try {
      await usersApi.update(Number(member.id), { department_id: null });
      message.success('Member removed from department');
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to remove member');
    }
  };

  const selectedDept = departments.find(d => d.id === selectedDeptIdForDetail);
  // A department admin may manage members only inside their own department.
  const canManageMembers = !!selectedDept && canManageDept(selectedDept);

  // One implementation of each row's controls, used by the table and by the
  // mobile cards, so the two can never disagree about what is permitted.
  const deptActions = (record: Department) => (
    <Space>
      <Button type="link" className="!px-0" onClick={() => setSelectedDeptIdForDetail(record.id)}>Members</Button>
      {canManageDept(record) && (
        <>
          <Button type="text" icon={<EditOutlined />} onClick={() => openEditDept(record)} title="Edit" />
          <Popconfirm
            title="Delete department?"
            description="This also detaches its members, templates, and workflows."
            okText="Delete"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleDeleteDept(record)}
          >
            <Button type="text" danger icon={<DeleteOutlined />} title="Delete" />
          </Popconfirm>
        </>
      )}
    </Space>
  );

  const memberActions = (record: Member) => (
    <Space>
      <Button type="text" icon={<EditOutlined />} onClick={() => openEditMember(record)} title="Edit" />
      <Popconfirm title="Remove this member from the department?" okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => handleRemoveMember(record)}>
        <Button type="text" danger icon={<DeleteOutlined />} title="Remove" />
      </Popconfirm>
    </Space>
  );

  const deptColumns = [
    {
      title: 'Department',
      dataIndex: 'name',
      key: 'name',
      render: (text: string, record: Department) => (
        <div className="flex items-start gap-3 min-w-0">
          <Avatar shape="square" icon={<ApartmentOutlined />} className="bg-indigo-500 text-white shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-slate-800 dark:text-slate-200 leading-snug">{text}</div>
            {record.description && (
              // Full description lives in the Members/detail view; here it is a
              // one-line hint with the full text on hover.
              <div className="text-xs text-slate-400 dark:text-slate-500 truncate max-w-[420px]" title={record.description}>
                {record.description}
              </div>
            )}
          </div>
        </div>
      )
    },
    {
      title: 'Code',
      dataIndex: 'code',
      key: 'code',
      width: 120,
      render: (code: string) => <Tag color="blue" className="font-mono">{code}</Tag>
    },
    {
      title: 'Members',
      dataIndex: 'members',
      key: 'membersCount',
      width: 100,
      align: 'center' as const,
      render: (members: Member[]) => <span className="font-semibold">{members.length}</span>
    },
    {
      title: 'Actions',
      key: 'actions',
      width: isAdmin ? 280 : 100,
      render: (_: unknown, record: Department) => deptActions(record)
    }
  ];

  const memberColumns = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => (
        <Space>
          <Avatar icon={<UserOutlined />} className="bg-slate-400" />
          <span className="font-semibold">{text}</span>
        </Space>
      )
    },
    {
      title: 'Email',
      dataIndex: 'email',
      key: 'email',
      render: (email: string) => (
        <span className="text-slate-500 dark:text-slate-400"><MailOutlined className="mr-1" /> {email}</span>
      )
    },
    {
      title: 'System Role',
      dataIndex: 'role',
      key: 'role',
      render: (role: Member['role']) => <Tag color={roleTagColor(role)}>{role}</Tag>
    },
    ...(canManageMembers ? [
      {
        title: 'Actions',
        key: 'actions',
        width: 120,
        render: (_: unknown, record: Member) => memberActions(record)
      }
    ] : [])
  ];

  if (selectedDept) {
    return (
      <div className="space-y-6 animate-fadeIn">
        <div className="flex items-center justify-between">
          <Button icon={<ArrowLeftOutlined />} onClick={() => setSelectedDeptIdForDetail(null)}>
            Back to Departments
          </Button>
          {canManageMembers && (
            <Space>
              <Button icon={<UserOutlined />} onClick={openAssignExisting}>
                Assign Existing
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={openAddMember}>
                Add Member
              </Button>
            </Space>
          )}
        </div>

        <Card title={`Department details: ${selectedDept.name}`} variant="borderless" className="shadow-sm">
          <Descriptions bordered column={2}>
            <Descriptions.Item label="Name">{selectedDept.name}</Descriptions.Item>
            <Descriptions.Item label="Department Code"><Tag color="blue" className="font-mono">{selectedDept.code}</Tag></Descriptions.Item>
            <Descriptions.Item label="Description" span={2}>{selectedDept.description}</Descriptions.Item>
            <Descriptions.Item label="Total Allocated Members">{selectedDept.members.length}</Descriptions.Item>
          </Descriptions>
        </Card>

        <Card title="Department Members & Roles" variant="borderless" className="shadow-sm">
          <ResponsiveTable<Member>
            columns={memberColumns}
            dataSource={selectedDept.members}
            rowKey="id"
            pageSize={0}
            scrollX={720}
            emptyText="No members added to this department yet."
            renderCard={(m) => (
              <div className="flex items-start gap-3">
                <Avatar icon={<UserOutlined />} className="bg-slate-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 break-words">{m.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 break-all">
                    <MailOutlined className="mr-1" />{m.email}
                  </div>
                  <Tag color={roleTagColor(m.role)} className="mt-2 !mr-0">{m.role}</Tag>
                </div>
                {canManageMembers && <div className="shrink-0 -mr-1.5">{memberActions(m)}</div>}
              </div>
            )}
          />
        </Card>

        <Modal
          title={editingMember ? 'Edit Member' : 'Add New Member'}
          open={isMemberModalOpen}
          onCancel={() => setIsMemberModalOpen(false)}
          onOk={() => memberForm.submit()}
          confirmLoading={saving}
          okText={editingMember ? 'Save Changes' : 'Add Member'}
          forceRender
        >
          <Form form={memberForm} layout="vertical" onFinish={handleSaveMember}>
            <Space.Compact block>
              <Form.Item name="firstName" label="First Name" rules={[{ required: true, message: 'First name' }]} className="w-1/2">
                <Input placeholder="John" />
              </Form.Item>
              <Form.Item name="lastName" label="Last Name" rules={[{ required: true, message: 'Last name' }]} className="w-1/2">
                <Input placeholder="Doe" />
              </Form.Item>
            </Space.Compact>
            <Form.Item name="email" label="Email Address" rules={[{ required: true, type: 'email', message: 'Please enter a valid email' }]}>
              <Input placeholder="j.doe@citygov.org" disabled={!!editingMember} />
            </Form.Item>
            <Form.Item name="role" label="Role Assignment" rules={[{ required: true, message: 'Please select a role' }]}>
              <Select placeholder="Assign Role" options={ROLE_OPTIONS.map(r => ({ value: r, label: r }))} />
            </Form.Item>
          </Form>
        </Modal>

        {/* Assign existing members (reassign users from other/no departments) */}
        <Modal
          title="Assign Existing Members"
          open={isAssignOpen}
          onCancel={() => setIsAssignOpen(false)}
          onOk={handleAssignExisting}
          confirmLoading={saving}
          okText="Assign"
          okButtonProps={{ disabled: assignIds.length === 0 }}
        >
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Pick existing people to move into <strong>{selectedDept.name}</strong>. They&apos;ll be reassigned from their current department.
          </p>
          <Select
            mode="multiple"
            className="w-full"
            placeholder="Search and select members..."
            loading={loadingAssignable}
            value={assignIds}
            onChange={setAssignIds}
            optionFilterProp="label"
            options={assignableUsers.map((u) => ({
              value: u.id,
              label: `${u.name} · ${u.role}${u.department_id ? '' : ' · Unassigned'} (${u.email})`,
            }))}
            notFoundContent={loadingAssignable ? 'Loading...' : 'No other members available'}
          />
        </Modal>

        <ScrollUpDown />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Municipal Departments</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">Create and manage departments, member rosters, and security permissions.</p>
        </div>
        {isSuperAdmin && (
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreateDept} className="shrink-0">
            Create Department
          </Button>
        )}
      </div>

      <Card variant="borderless" className="shadow-sm">
        <ResponsiveTable<Department>
          columns={deptColumns}
          dataSource={departments}
          rowKey="id"
          loading={loadingData}
          pageSize={10}
          scrollX={760}
          emptyText="No departments yet."
          renderCard={(d) => (
            <>
              <div className="flex items-start gap-3">
                <Avatar shape="square" icon={<ApartmentOutlined />} className="bg-indigo-500 text-white shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 break-words leading-snug">{d.name}</div>
                  {d.description && (
                    <div className="text-xs text-slate-400 dark:text-slate-500 break-words mt-0.5">{d.description}</div>
                  )}
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Tag color="blue" className="font-mono !mr-0">{d.code}</Tag>
                <CardField label="Members">{d.members.length}</CardField>
              </div>
              <div className="mt-1 -ml-1">{deptActions(d)}</div>
            </>
          )}
        />
      </Card>

      <Modal
        title={editingDept ? 'Edit Department' : 'Create New Department'}
        open={isDeptModalOpen}
        onCancel={() => setIsDeptModalOpen(false)}
        onOk={() => deptForm.submit()}
        confirmLoading={saving}
        okText={editingDept ? 'Save Changes' : 'Create'}
        forceRender
      >
        <Form form={deptForm} layout="vertical" onFinish={handleSaveDept}>
          <Form.Item name="name" label="Department Name" rules={[{ required: true, message: 'Please enter department name' }]}>
            <Input placeholder="e.g. Planning & Zoning Commission" />
          </Form.Item>
          <Form.Item name="code" label="Department Code (Short Code)" rules={[{ required: true, message: 'Please enter department code' }]}>
            <Input placeholder="e.g. PZC" maxLength={8} />
          </Form.Item>
          <Form.Item name="description" label="Description / Scope of Authority" rules={[{ required: true, message: 'Please enter description' }]}>
            <Input.TextArea placeholder="Describe the focus area and legislative duties of the department..." rows={4} />
          </Form.Item>
        </Form>
      </Modal>

      <ScrollUpDown />
    </div>
  );
};
