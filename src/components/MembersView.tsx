"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, Button, Space, Tag, Avatar, Input, Select, Modal, Form, Popconfirm, App, Row, Col } from "antd";
import type { TableProps } from "antd";
import { ResponsiveTable } from "./ResponsiveTable";
import { ScrollUpDown } from "./ScrollUpDown";
import { PlusOutlined, UserOutlined, MailOutlined, PhoneOutlined, EditOutlined, SearchOutlined, FilterOutlined, StopOutlined, CheckCircleOutlined } from "@ant-design/icons";
import { useApp } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { usersApi, ApiUser } from "../lib/services";
import { ApiError } from "../lib/api";

const ROLE_OPTIONS = ["Admin", "Department Admin", "City Council Admin", "Planning Commission", "City Clerk", "Creator", "Reviewer", "Approver", "Viewer"];

// Narrowest width at which all six member columns are still readable — the sum
// of the column widths below. Under this the table scrolls rather than squeezes.
const TABLE_MIN_W = 940;
const PAGE_SIZE = 12;
const roleColor = (role: string) =>
  role === "Super Admin" ? "magenta"
  : role === "Admin" ? "cyan"
  : role === "Department Admin" ? "red"
  : role === "City Council Admin" ? "volcano"
  : role === "Planning Commission" ? "geekblue"
  : role === "City Clerk" ? "gold"
  : role === "Approver" ? "green"
  : role === "Reviewer" ? "purple"
  : role === "Creator" ? "blue"
  : "default";

export const MembersView: React.FC = () => {
  const { departments, refreshData } = useApp();
  const { user } = useAuth();
  const isSuperAdmin = !!(user?.is_superuser || user?.role === "Super Admin");
  const isAdmin = user?.role === "Admin";
  const isDeptAdmin = user?.role === "Department Admin";
  // Super admins + Admins manage anyone; a department admin only members of their own department.
  const isOrgAdmin = isSuperAdmin || isAdmin;
  const canManageMember = (u: ApiUser) =>
    isOrgAdmin || (isDeptAdmin && u.department_id != null && u.department_id === user?.department_id);
  // Only the Super Admin (system administrator) may grant the elevated Admin role.
  const assignableRoles = ROLE_OPTIONS.filter((r) => r !== "Admin" || isSuperAdmin);
  const { message } = App.useApp();

  const [users, setUsers] = useState<ApiUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string | undefined>();
  const [deptFilter, setDeptFilter] = useState<string | undefined>();
  const activeFilterCount = [search, roleFilter, deptFilter].filter(Boolean).length;
  const clearFilters = () => {
    setSearch("");
    setRoleFilter(undefined);
    setDeptFilter(undefined);
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApiUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const deptName = useMemo(() => {
    const m: Record<string, string> = {};
    departments.forEach((d) => (m[d.id] = d.name));
    return m;
  }, [departments]);

  // Department admins may only target their own department; super admins see all.
  const deptOptions = departments
    .filter((d) => isOrgAdmin || (isDeptAdmin && Number(d.id) === user?.department_id))
    .map((d) => ({ value: d.id, label: d.name }));

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await usersApi.list({
        department_id: deptFilter ? Number(deptFilter) : undefined,
        role: roleFilter,
        search: search || undefined,
      });
      setUsers(res.items);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to load members");
    } finally {
      setLoading(false);
    }
  }, [deptFilter, roleFilter, search, message]);

  useEffect(() => {
    const t = setTimeout(fetchUsers, 250);
    return () => clearTimeout(t);
  }, [fetchUsers]);

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setModalOpen(true);
  };
  const openEdit = (u: ApiUser) => {
    setEditing(u);
    form.setFieldsValue({
      first_name: u.first_name,
      last_name: u.last_name,
      email: u.email,
      phone: u.phone || "",
      role: u.role,
      department_id: u.department_id ? String(u.department_id) : undefined,
    });
    setModalOpen(true);
  };

  const handleSave = async (vals: Record<string, string>) => {
    setSaving(true);
    try {
      const deptId = vals.department_id ? Number(vals.department_id) : null;
      if (editing) {
        await usersApi.update(editing.id, {
          first_name: vals.first_name,
          last_name: vals.last_name,
          phone: vals.phone || undefined,
          role: vals.role,
          department_id: deptId,
        });
        message.success("Member updated");
      } else {
        await usersApi.create({
          email: vals.email,
          first_name: vals.first_name,
          last_name: vals.last_name,
          role: vals.role,
          department_id: deptId,
        });
        message.success("Member added — they sign in with a one-time code (OTP).");
      }
      setModalOpen(false);
      await fetchUsers();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to save member");
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (u: ApiUser) => {
    try {
      await usersApi.deactivate(u.id);
      message.success("Member deactivated");
      await fetchUsers();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to deactivate");
    }
  };

  const activate = async (u: ApiUser) => {
    try {
      await usersApi.update(u.id, { is_active: true });
      message.success("Member reactivated");
      await fetchUsers();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to reactivate");
    }
  };

  // One implementation of the row controls, shared by the table and the mobile
  // cards, so the two views can never drift apart on what a member can do.
  const memberActions = (u: ApiUser) =>
    canManageMember(u) ? (
      <Space>
        <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(u)} title="Edit" />
        {u.is_active ? (
          <Popconfirm title="Deactivate this member?" okText="Deactivate" okButtonProps={{ danger: true }} onConfirm={() => deactivate(u)} disabled={u.is_superuser}>
            <Button type="text" danger icon={<StopOutlined />} disabled={u.is_superuser} title="Deactivate" />
          </Popconfirm>
        ) : (
          <Popconfirm title="Reactivate this member?" okText="Activate" onConfirm={() => activate(u)}>
            <Button type="text" className="!text-emerald-600 dark:!text-emerald-400" icon={<CheckCircleOutlined />} title="Activate" />
          </Popconfirm>
        )}
      </Space>
    ) : null;

  const departmentLabel = (id: number | null) =>
    id && deptName[String(id)] ? deptName[String(id)] : null;

  // Widths are declared so the six columns keep a stable layout once the table
  // starts scrolling horizontally (see `scroll` below); they add up to TABLE_MIN_W.
  const columns: TableProps<ApiUser>["columns"] = [
    {
      title: "Member",
      key: "name",
      width: 260,
      render: (_: unknown, u: ApiUser) => (
        <Space>
          <Avatar src={u.avatar_url || undefined} className="bg-indigo-500 text-white shrink-0">
            {(u.first_name?.[0] || "") + (u.last_name?.[0] || "") || <UserOutlined />}
          </Avatar>
          <div className="min-w-0">
            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{u.name}</div>
            {/* A long address must not stretch the row: it truncates, with the
                full value kept in the tooltip so nothing becomes unreachable. */}
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate" title={u.email}>
              <MailOutlined className="mr-1" />{u.email}
            </div>
          </div>
        </Space>
      ),
    },
    { title: "Phone", dataIndex: "phone", key: "phone", width: 150, render: (p: string | null) => p ? <span className="text-xs whitespace-nowrap"><PhoneOutlined className="mr-1" />{p}</span> : <span className="text-slate-400 dark:text-slate-400 text-xs">—</span> },
    {
      title: "Role", dataIndex: "role", key: "role", width: 150,
      filters: ROLE_OPTIONS.map((r) => ({ text: r, value: r })),
      filterMultiple: false,
      filteredValue: roleFilter ? [roleFilter] : null,
      render: (r: string) => <Tag color={roleColor(r)}>{r}</Tag>,
    },
    {
      title: "Department", dataIndex: "department_id", key: "dept", width: 160, ellipsis: true,
      filters: deptOptions.map((d) => ({ text: d.label, value: d.value })),
      filterMultiple: false,
      filteredValue: deptFilter ? [deptFilter] : null,
      render: (id: number | null) => departmentLabel(id) ?? <span className="text-slate-400 dark:text-slate-400">Unassigned</span>,
    },
    { title: "Status", dataIndex: "is_active", key: "status", width: 110, render: (a: boolean) => <Tag color={a ? "success" : "default"}>{a ? "Active" : "Inactive"}</Tag> },
    {
      title: "Actions", key: "actions", width: 110, fixed: "right",
      render: (_: unknown, u: ApiUser) =>
        memberActions(u) ?? <span className="text-slate-300 dark:text-slate-600">—</span>,
    },
  ];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Wraps rather than squeezes: on a phone the button drops under the
          heading instead of compressing the title to two words per line. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Members</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">All members across departments. Assign existing people to departments, change roles, or add new members.</p>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} className="shrink-0">Add Member</Button>
      </div>

      <Card variant="borderless" className="shadow-sm members-card">
        {/* Filter toolbar — shared .filter-fields styles live in globals.css. */}
        <style>{`
          /* Column filter funnels: visible at rest, indigo on hover/when active. */
          .members-card .ant-table-filter-trigger {
            color: #94a3b8;
            font-size: 13px;
            border-radius: 6px;
          }
          .members-card .ant-table-filter-trigger:hover {
            color: #6366f1;
            background: rgba(99, 102, 241, 0.1);
          }
          .members-card .ant-table-filter-trigger.active {
            color: #6366f1;
          }
        `}</style>
        <div className="filter-fields mb-5">
          <div className="flex items-center justify-between mb-2">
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
          <Row gutter={[12, 12]} align="middle">
            <Col xs={24} sm={12} md={10}>
              <Input
                allowClear
                className={search ? "filter-active" : ""}
                prefix={<SearchOutlined className="text-indigo-400" />}
                placeholder="Search name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </Col>
            {/* The card view has no column headers, so role and department get
                real controls there. On the table these would only duplicate the
                funnels, so each set shows for exactly one view. */}
            <Col xs={12} className="md:hidden">
              <Select
                allowClear
                className={`w-full ${roleFilter ? "filter-active" : ""}`}
                placeholder="Role"
                value={roleFilter}
                onChange={(v) => setRoleFilter(v)}
                options={ROLE_OPTIONS.map((r) => ({ value: r, label: r }))}
              />
            </Col>
            <Col xs={12} className="md:hidden">
              <Select
                allowClear
                className={`w-full ${deptFilter ? "filter-active" : ""}`}
                placeholder="Department"
                value={deptFilter}
                onChange={(v) => setDeptFilter(v)}
                options={deptOptions}
              />
            </Col>
            <Col md={14} className="hidden md:block">
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Shortlist by role or department with the <FilterOutlined className="text-indigo-400" /> icon on those columns.
              </span>
            </Col>
          </Row>
        </div>

        <ResponsiveTable<ApiUser>
          columns={columns}
          dataSource={users}
          rowKey="id"
          loading={loading}
          pageSize={PAGE_SIZE}
          scrollX={TABLE_MIN_W}
          emptyText="No members match the filters."
          onChange={(_, filters) => {
            setRoleFilter((filters.role?.[0] as string) || undefined);
            setDeptFilter((filters.dept?.[0] as string) || undefined);
          }}
          renderCard={(u) => (
            <>
              <div className="flex items-start gap-3">
                <Avatar src={u.avatar_url || undefined} className="bg-indigo-500 text-white shrink-0">
                  {(u.first_name?.[0] || "") + (u.last_name?.[0] || "") || <UserOutlined />}
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 break-words">{u.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 break-all">
                    <MailOutlined className="mr-1" />{u.email}
                  </div>
                  {u.phone && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      <PhoneOutlined className="mr-1" />{u.phone}
                    </div>
                  )}
                </div>
                <div className="shrink-0 -mr-1.5">{memberActions(u)}</div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <Tag color={roleColor(u.role)} className="!mr-0">{u.role}</Tag>
                <Tag color={u.is_active ? "success" : "default"} className="!mr-0">
                  {u.is_active ? "Active" : "Inactive"}
                </Tag>
                <span className="text-xs text-slate-500 dark:text-slate-400 min-w-0 break-words">
                  {departmentLabel(u.department_id) ?? "Unassigned"}
                </span>
              </div>
            </>
          )}
        />
      </Card>

      <Modal
        title={editing ? "Edit Member" : "Add Member"}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        okText={editing ? "Save Changes" : "Add Member"}
        forceRender
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          {/* Paired fields sit side by side from the small breakpoint up and
              stack on a phone, where two half-width inputs are unusable. */}
          <Row gutter={12}>
            <Col xs={24} sm={12}><Form.Item name="first_name" label="First name" rules={[{ required: true, message: "First name" }]}><Input placeholder="John" /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="last_name" label="Last name" rules={[{ required: true, message: "Last name" }]}><Input placeholder="Doe" /></Form.Item></Col>
          </Row>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: "email", message: "Valid email required" }]}>
            <Input placeholder="j.doe@citygov.org" disabled={!!editing} />
          </Form.Item>
          <Form.Item name="phone" label="Phone (optional)"><Input placeholder="+1 (555) 123-4567" /></Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="role" label="Role" rules={[{ required: true, message: "Select a role" }]}>
                <Select placeholder="Role" options={assignableRoles.map((r) => ({ value: r, label: r }))} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="department_id" label="Department">
                <Select allowClear placeholder="Assign department" options={deptOptions} />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>

      <ScrollUpDown />
    </div>
  );
};
