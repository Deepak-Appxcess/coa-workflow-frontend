"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import { App, ConfigProvider, theme as antdTheme, Spin } from 'antd';
import { AppProvider } from '../context/AppContext';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { buildAntdTheme } from '../lib/antdTheme';
import { LoginView } from './LoginView';

/** antd + Tailwind wired to the user's theme. Used by every signed-in screen and
 *  by the admin portal, so both follow the same preference. */
const AntdThemeWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { theme } = useTheme();

  return (
    <ConfigProvider theme={buildAntdTheme(theme)}>
      <App>
        <div className={`${theme === 'dark' ? 'dark' : ''} min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100`}>
          {children}
        </div>
      </App>
    </ConfigProvider>
  );
};

// Decides between the login screen and the authenticated app.
const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();
  const pathname = usePathname();

  // The public website (/public) is unauthenticated — render it directly inside
  // an Ant Design provider, skipping the login gate and the app chrome.
  if (pathname?.startsWith('/public')) {
    return (
      <ConfigProvider
        theme={{ algorithm: antdTheme.defaultAlgorithm, token: { colorPrimary: '#6366f1', borderRadius: 10 } }}
      >
        <App>{children}</App>
      </ConfigProvider>
    );
  }

  // The admin portal (/admin) gates itself — it signs a user in and then checks
  // that they administer the organisation — so it renders instead of, not behind,
  // the staff login below. It gets the themed provider because a preference set
  // while signing in should be the one the workspace opens with.
  if (pathname?.startsWith('/admin')) {
    return <AntdThemeWrapper>{children}</AntdThemeWrapper>;
  }

  if (loading) {
    return (
      <AntdThemeWrapper>
        <div className="min-h-screen flex items-center justify-center">
          <Spin size="large" />
        </div>
      </AntdThemeWrapper>
    );
  }

  if (!isAuthenticated) {
    return (
      <AntdThemeWrapper>
        <LoginView />
      </AntdThemeWrapper>
    );
  }

  return (
    <AppProvider>
      <AntdThemeWrapper>{children}</AntdThemeWrapper>
    </AppProvider>
  );
};

export const ClientWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    // Theme sits outside the auth gate so the screens shown *before* sign-in can
    // read and change it.
    <ThemeProvider>
      <AuthProvider>
        <AuthGate>{children}</AuthGate>
      </AuthProvider>
    </ThemeProvider>
  );
};
