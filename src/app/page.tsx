"use client";

import React from 'react';
import { Layout, Menu, Button, Avatar, Badge, Breadcrumb, Dropdown, Drawer, Grid, Result } from 'antd';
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
  LockOutlined,
  MenuOutlined,
  SearchOutlined,
  LogoutOutlined
} from '@ant-design/icons';
import { useApp, ModuleType } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { canOpenModule } from '../lib/rbac';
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
import { BackButton } from '../components/BackButton';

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
  const { user, permissions, logout } = useAuth();
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [navOpen, setNavOpen] = React.useState(false);
  // Phone-width search sheet; above `md` the field lives in the header itself.
  const [searchOpen, setSearchOpen] = React.useState(false);

  // Below `lg` the sidebar becomes a slide-over drawer instead of eating a third
  // of a phone screen. `mounted` keeps the first client render matching the server
  // one (antd's breakpoint hook reports nothing until it has measured).
  const screens = Grid.useBreakpoint();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const isCompact = mounted && !screens.lg;

  // How a department knows: count of meeting invites still awaiting their approval.
  const [meetingInviteCount, setMeetingInviteCount] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    const deptId = (user as { department_id?: number | string } | null)?.department_id;
    // The meetings list is module-gated server-side, so asking without the module
    // is a guaranteed 403 on every navigation. Skip it instead of swallowing it.
    if (!deptId || !canOpenModule(permissions, 'meetings')) { setMeetingInviteCount(0); return; }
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
  }, [user, permissions, activeModule]);

  const initials = user
    ? `${user.first_name?.[0] ?? ''}${user.last_name?.[0] ?? ''}`.toUpperCase()
    : '';
  const deptLabel = user?.is_superuser ? 'System Administrator' : user?.role;

  // Every module the app has, in sidebar order. Which of them this user actually
  // sees comes from the server's permission envelope — not from a role string
  // compared inline, which is how `settings` and `departments` ended up gated on an
  // ad-hoc `isAdmin` while `templates`, `workflows` and `merge` were gated on
  // nothing at all.
  const ALL_MENU_ITEMS: { key: ModuleType; icon: React.ReactNode; label: React.ReactNode }[] = [
    { key: 'dashboard', icon: <DashboardOutlined />, label: 'Dashboard' },
    { key: 'departments', icon: <ApartmentOutlined />, label: 'Departments' },
    { key: 'members', icon: <TeamOutlined />, label: 'Members' },
    { key: 'templates', icon: <FileTextOutlined />, label: 'Templates' },
    { key: 'workflows', icon: <BranchesOutlined />, label: 'Workflows' },
    { key: 'agenda', icon: <AuditOutlined />, label: 'Agenda Items' },
    {
      key: 'meetings',
      icon: <CalendarOutlined />,
      label: meetingInviteCount > 0
        ? <span className="flex items-center justify-between gap-2">Meetings<Badge count={meetingInviteCount} size="small" /></span>
        : 'Meetings',
    },
    { key: 'merge', icon: <FileDoneOutlined />, label: 'Merged Agenda Items' },
    { key: 'reports', icon: <HistoryOutlined />, label: 'History' },
    { key: 'settings', icon: <SettingOutlined />, label: 'Settings' },
  ];

  const menuItems = ALL_MENU_ITEMS.filter(i => canOpenModule(permissions, i.key));

  const openModule = (key: string) => {
    // Reset drilldowns when switching modules
    setSelectedAgendaIdForReview(null);
    setSelectedDeptIdForDetail(null);
    setSelectedWorkflowIdForDesign(null);
    setActiveModule(key as ModuleType);
    setNavOpen(false);
  };

  const navMenu = (
    <Menu
      mode="inline"
      selectedKeys={[activeModule]}
      onClick={({ key }) => openModule(key)}
      items={menuItems}
      className="border-none mt-2"
      style={{ background: 'transparent', borderInlineEnd: 'none' }}
    />
  );

  const brand = (
    <div className="h-16 flex items-center justify-center lg:justify-start gap-3 border-b border-slate-200 dark:border-slate-700 px-2 lg:px-4 bg-white dark:bg-slate-900">
      <div className="flex flex-col justify-center text-left">
        <img src="/label.png" alt="LRGVDC" className="h-7 object-contain dark:[filter:brightness(0)_invert(1)]" />
        <span className="text-[9px] font-bold tracking-widest text-blue-700 dark:text-indigo-300 uppercase mt-0.5">
          Work Flow Console
        </span>
      </div>
    </div>
  );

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

  // Content Router. The hash drives `activeModule`, so this must re-check access:
  // hiding a menu entry is presentation, not enforcement, and someone can always
  // type `#settings`. (The API refuses regardless — this just avoids a screen full
  // of failed requests.)
  const renderContent = () => {
    if (permissions && !canOpenModule(permissions, activeModule)) {
      return (
        <Result
          icon={<LockOutlined className="text-slate-300 dark:text-slate-600" />}
          title="You don't have access to this section"
          subTitle={`Your role (${permissions.role}) doesn't include the ${activeModule} module. Contact an administrator if you need it.`}
          extra={<Button type="primary" onClick={() => openModule('dashboard')}>Back to dashboard</Button>}
        />
      );
    }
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


      {/* Sidebar Navigation — a persistent rail on desktop, a slide-over on phones
          and tablets so the content column keeps its full width. */}
      {isCompact ? (
        <Drawer
          placement="left"
          open={navOpen}
          onClose={() => setNavOpen(false)}
          width={264}
          closable={false}
          styles={{
            body: { padding: 0, background: theme === 'dark' ? '#0f172a' : '#ffffff' },
            header: { display: 'none' },
          }}
        >
          {brand}
          {navMenu}
        </Drawer>
      ) : (
        <Sider
          width={240}
          theme={theme === 'dark' ? 'dark' : 'light'}
          className="shadow-md"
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
          {brand}
          {navMenu}
        </Sider>
      )}

      <Layout className="flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
        {/* Top Header */}
        {/* One row at every width. The search box used to be given a full-width
            row of its own below `md`, which is what made the header two lines on a
            phone; it is now a button there that opens the same search in a sheet. */}
        <Header
          className={`!h-16 flex flex-nowrap items-center gap-1 sm:gap-2 md:gap-3 px-2 sm:px-6 leading-normal border-b ${theme === 'dark'
              ? 'bg-slate-950 border-slate-900'
              : 'bg-white border-slate-200'
            }`}
        >
          {/* Drawer toggle — only rendered where the sidebar has become a drawer. */}
          {isCompact && (
            <Button
              type="text"
              shape="circle"
              aria-label="Open navigation"
              icon={<MenuOutlined className="text-lg" />}
              onClick={() => setNavOpen(true)}
            />
          )}

          {/* Back sits with the breadcrumb because it moves along the same path:
              one step up the trail the breadcrumb is showing. */}
          <BackButton />

          {/* Breadcrumb path. Truncates rather than wrapping so the header stays
              one row on narrow screens. */}
          <div className="min-w-0 shrink truncate">
            <Breadcrumb items={getBreadcrumbs()} />
          </div>

          {/* Global search — one bar across agendas, meetings, templates,
              workflows, departments and members. On phones it drops to its own
              full-width row (order-3) so it never crowds the breadcrumb/icons.
              `leading-normal` stops the Header's 64px line-height stretching it. */}
          <div className="hidden md:flex flex-1 min-w-0 items-center justify-center px-6 leading-normal">
            <div className="w-full max-w-md min-w-0">
              <GlobalSearch />
            </div>
          </div>

          {/* Right Header Options */}
          <div className="flex items-center gap-0.5 sm:gap-3 ml-auto md:ml-0 shrink-0">
            {/* Search, where the full field will not fit. */}
            <Button
              type="text"
              shape="circle"
              className="md:hidden"
              aria-label="Search"
              icon={<SearchOutlined className="text-lg" />}
              onClick={() => setSearchOpen(true)}
            />

            {/* Notification Bell — the first thing to go when space is short. */}
              <Button
                type="text"
                shape="circle"
                className="hidden sm:inline-flex"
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
              <div className="flex items-center gap-3 sm:pl-2 sm:border-l border-slate-200/20 dark:border-slate-700/20 cursor-pointer">
                <Avatar src={user?.avatar_url || undefined} className="bg-indigo-500 text-white">
                  {initials || <UserOutlined />}
                </Avatar>
                <div className="hidden lg:flex flex-col text-left leading-none">
                  <span className="font-semibold text-xs text-slate-800 dark:text-slate-200">{user?.name}</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-400">{deptLabel}</span>
                </div>
              </div>
            </Dropdown>
          </div>
        </Header>

        {/* Search on a phone: the same component, given the width it needs in a
            sheet rather than squeezed into a header row it cannot fit. */}
        <Drawer
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          placement="top"
          height="auto"
          closable={false}
          styles={{ body: { padding: 12 } }}
        >
          <GlobalSearch onNavigate={() => setSearchOpen(false)} />
        </Drawer>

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
