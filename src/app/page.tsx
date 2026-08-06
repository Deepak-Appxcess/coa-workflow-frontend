"use client";

import React from 'react';
import { Layout, Menu, Button, Space, Avatar, Badge, Breadcrumb, Dropdown } from 'antd';
import {
  DashboardOutlined,
  ApartmentOutlined,
  TeamOutlined,
  FileTextOutlined,
  BranchesOutlined,
  AuditOutlined,
  FileDoneOutlined,
  SettingOutlined,
  CalendarOutlined,
  HistoryOutlined,
  SunOutlined,
  MoonOutlined,
  BellOutlined,
  UserOutlined,
  CheckCircleOutlined,
  LogoutOutlined
} from '@ant-design/icons';
import { useApp, ModuleType } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { meetingApi } from '../lib/services';
import { PasswordSetupPrompt } from '../components/PasswordSetupPrompt';
import { ProfileSettings } from '../components/ProfileSettings';
import { DashboardView } from '../components/DashboardView';
import { DepartmentsView } from '../components/DepartmentsView';
import { MembersView } from '../components/MembersView';
import { TemplatesView } from '../components/TemplatesView';
import { WorkflowsView } from '../components/WorkflowsView';
import { AgendaView } from '../components/AgendaView';
import { MeetingsView } from '../components/MeetingsView';
import { MergeView } from '../components/MergeView';
import { ReportsView } from '../components/ReportsView';
import { SettingsView } from '../components/SettingsView';
import { GlobalSearch } from '../components/GlobalSearch';

const { Header, Sider, Content } = Layout;

export default function Home() {
  const {
    theme,
    setTheme,
    activeModule,
    setActiveModule,
    selectedAgendaIdForReview,
    setSelectedAgendaIdForReview,
    selectedDeptIdForDetail,
    setSelectedDeptIdForDetail,
    selectedWorkflowIdForDesign,
    setSelectedWorkflowIdForDesign
  } = useApp();
  const { user, logout } = useAuth();
  const [profileOpen, setProfileOpen] = React.useState(false);

  // How a department knows: count of meeting invites still awaiting their approval.
  const [meetingInviteCount, setMeetingInviteCount] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    const deptId = (user as { department_id?: number | string } | null)?.department_id;
    if (!deptId) { setMeetingInviteCount(0); return; }
    (async () => {
      try {
        const meetings = await meetingApi.list();
        if (!active) return;
        const count = meetings.reduce(
          (n, m) => n + m.departments.filter(d => d.status === 'Invited' && String(d.department_id) === String(deptId)).length,
          0,
        );
        setMeetingInviteCount(count);
      } catch { /* silent — badge just stays 0 */ }
    })();
    return () => { active = false; };
  }, [user, activeModule]);

  const initials = user
    ? `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? ''}`.toUpperCase()
    : '';
  const deptLabel = user?.is_superuser ? 'System Administrator' : user?.role;

  const isAdmin = user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin' || user?.role === 'Department Admin';

  // Sidebar Menu Items - dynamically filtered based on user permissions
  const menuItems = [
    {
      key: 'dashboard',
      icon: <DashboardOutlined />,
      label: 'Dashboard',
    },
    ...(isAdmin ? [
      {
        key: 'departments',
        icon: <ApartmentOutlined />,
        label: 'Departments',
      },
      {
        key: 'members',
        icon: <TeamOutlined />,
        label: 'Members',
      }
    ] : []),
    {
      key: 'templates',
      icon: <FileTextOutlined />,
      label: 'Templates',
    },
    {
      key: 'workflows',
      icon: <BranchesOutlined />,
      label: 'Workflows',
    },
    {
      key: 'agenda',
      icon: <AuditOutlined />,
      label: 'Agenda Items',
    },
    {
      key: 'merge',
      icon: <FileDoneOutlined />,
      label: 'Merged Agenda Items',
    },
    {
      key: 'reports',
      icon: <HistoryOutlined />,
      label: 'History',
    },
    ...(isAdmin ? [
      {
        key: 'settings',
        icon: <SettingOutlined />,
        label: 'Settings',
      }
    ] : []),
  ];

  // Helper to get breadcrumb path based on current state
  const getBreadcrumbs = () => {
    const crumbs = [{ title: 'AgendaFlow' }];

    // Capitalize module name ('reports' shows as "History"; 'merge' as "Merged Agenda Items").
    const moduleName = activeModule === 'reports'
      ? 'History'
      : activeModule === 'merge'
      ? 'Merged Agenda Items'
      : activeModule.charAt(0).toUpperCase() + activeModule.slice(1);
    crumbs.push({ title: moduleName });

    if (activeModule === 'departments' && selectedDeptIdForDetail) {
      crumbs.push({ title: 'Department Members' });
    } else if (activeModule === 'workflows' && selectedWorkflowIdForDesign) {
      crumbs.push({ title: 'Workflow Designer' });
    } else if (activeModule === 'agenda' && selectedAgendaIdForReview) {
      crumbs.push({ title: 'Review Board' });
    }

    return crumbs;
  };

  // Content Router
  const renderContent = () => {
    switch (activeModule) {
      case 'dashboard':
        return <DashboardView />;
      case 'departments':
        return <DepartmentsView />;
      case 'members':
        return <MembersView />;
      case 'templates':
        return <TemplatesView />;
      case 'workflows':
        return <WorkflowsView />;
      case 'agenda':
        return <AgendaView />;
      case 'meetings':
        return <MeetingsView />;
      case 'merge':
        return <MergeView />;
      case 'reports':
        return <ReportsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView />;
    }
  };

  return (
    <Layout className="h-screen overflow-hidden">
      {/* Recommends password setup to OTP users who haven't set one (shows each login). */}
      <PasswordSetupPrompt />
      <ProfileSettings open={profileOpen} onClose={() => setProfileOpen(false)} />


      {/* Sidebar Navigation */}
      <Sider
        width={240}
        theme={theme === 'dark' ? 'dark' : 'light'}
        className="shadow-md"
        breakpoint="lg"
        collapsedWidth="64"
        style={{
          height: '100vh',
          position: 'sticky',
          top: 0,
          left: 0,
          overflow: 'auto',
          // Keep the sidebar on the app's slate palette instead of antd's default dark-sider color.
          background: theme === 'dark' ? '#0f172a' : '#ffffff',
          borderRight: theme === 'dark' ? '1px solid #1e293b' : '1px solid #e2e8f0',
        }}
      >
        <div className="h-16 flex items-center justify-center lg:justify-start gap-3 border-b border-slate-200 dark:border-slate-700 px-2 lg:px-4 bg-white dark:bg-slate-900">
          <div className="flex flex-col justify-center text-left">
            <img src="/label.png" alt="LRGVDC" className="h-7 object-contain dark:[filter:brightness(0)_invert(1)]" />
            <span className="text-[9px] font-bold tracking-widest text-blue-700 dark:text-indigo-300 uppercase mt-0.5">
              Work Flow Console
            </span>
          </div>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[activeModule]}
          onClick={({ key }) => {
            // Reset drilldowns when switching modules
            setSelectedAgendaIdForReview(null);
            setSelectedDeptIdForDetail(null);
            setSelectedWorkflowIdForDesign(null);
            setActiveModule(key as ModuleType);
          }}
          items={menuItems}
          className="border-none mt-2"
          style={{ background: 'transparent', borderInlineEnd: 'none' }}
        />
      </Sider>

      <Layout className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
        {/* Top Header */}
        <Header
          className={`min-h-16 !h-auto md:!h-16 flex flex-wrap md:flex-nowrap items-center gap-2 md:gap-3 px-3 sm:px-6 py-2 md:py-0 leading-normal border-b ${theme === 'dark'
              ? 'bg-slate-950 border-slate-900'
              : 'bg-white border-slate-200'
            }`}
        >
          {/* Breadcrumb path */}
          <Breadcrumb items={getBreadcrumbs()} />

          {/* Global search — one bar across agendas, meetings, templates,
              workflows, departments and members. On phones it drops to its own
              full-width row (order-3) so it never crowds the breadcrumb/icons.
              `leading-normal` stops the Header's 64px line-height stretching it. */}
          <div className="order-3 md:order-2 w-full md:flex-1 min-w-0 flex items-center md:justify-center md:px-6 leading-normal">
            <div className="w-full md:max-w-md min-w-0">
              <GlobalSearch />
            </div>
          </div>

          {/* Right Header Options */}
          <Space size={16} className="order-2 md:order-3 ml-auto md:ml-0">
            

            {/* Notification Bell */}
              <Button
                type="text"
                shape="circle"
                icon={<BellOutlined className="text-lg" />}
              />
            

            {/* Dark/Light Mode Toggle */}
            <Button
              type="text"
              shape="circle"
              icon={theme === 'dark' ? <SunOutlined className="text-lg text-yellow-400" /> : <MoonOutlined className="text-lg text-slate-500" />}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            />

            {/* User Profile */}
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  {
                    key: 'profile',
                    label: (
                      <div className="py-1">
                        <div className="font-semibold text-sm">{user?.name}</div>
                        <div className="text-xs text-slate-400 dark:text-slate-400">{user?.email}</div>
                      </div>
                    ),
                    disabled: true,
                  },
                  { type: 'divider' },
                  {
                    key: 'profile-settings',
                    icon: <SettingOutlined />,
                    label: 'Profile Settings',
                    onClick: () => setProfileOpen(true),
                  },
                  {
                    key: 'logout',
                    icon: <LogoutOutlined />,
                    label: 'Sign out',
                    danger: true,
                    onClick: () => logout(),
                  },
                ],
              }}
            >
              <div className="flex items-center gap-3 pl-2 border-l border-slate-200/20 dark:border-slate-700/20 cursor-pointer">
                <Avatar src={user?.avatar_url || undefined} className="bg-indigo-500 text-white">
                  {initials || <UserOutlined />}
                </Avatar>
                <div className="hidden lg:flex flex-col text-left leading-none">
                  <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">{user?.name}</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-400">{deptLabel}</span>
                </div>
              </div>
            </Dropdown>
          </Space>
        </Header>

        {/* Page Content View */}
        <Content
          className={`p-3 sm:p-6 overflow-x-hidden overflow-y-auto ${theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
            }`}
        >
          <div className="max-w-7xl mx-auto min-w-0">
            {renderContent()}
          </div>
        </Content>
      </Layout>
    </Layout>
  );
}
