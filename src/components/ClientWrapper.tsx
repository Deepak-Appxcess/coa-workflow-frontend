"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import { App, ConfigProvider, theme as antdTheme, Spin } from 'antd';
import { AppProvider, useApp } from '../context/AppContext';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { LoginView } from './LoginView';

const AntdThemeWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { theme } = useApp();

  return (
    <ConfigProvider
      theme={{
        algorithm: theme === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: '#6366f1',
          colorSuccess: '#10b981',
          colorWarning: '#f59e0b',
          colorError: '#ef4444',
          colorInfo: '#3b82f6',
          borderRadius: 10,
          fontFamily: 'var(--font-geist-sans), Arial, sans-serif',
        },
        components: {
          Button: {
            controlHeight: 38,
            paddingInline: 20,
          },
          Table: {
            headerBg: theme === 'dark' ? '#1f2937' : '#f9fafb',
            headerColor: theme === 'dark' ? '#f3f4f6' : '#1f2937',
          },
          Card: {
            headerBg: theme === 'dark' ? '#1e293b' : '#f8fafc',
          }
        }
      }}
    >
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

  if (loading) {
    return (
      <ConfigProvider theme={{ algorithm: antdTheme.darkAlgorithm, token: { colorPrimary: '#6366f1' } }}>
        <div className="min-h-screen flex items-center justify-center bg-slate-950">
          <Spin size="large" />
        </div>
      </ConfigProvider>
    );
  }

  if (!isAuthenticated) {
    return (
      <ConfigProvider theme={{ algorithm: antdTheme.darkAlgorithm, token: { colorPrimary: '#6366f1', borderRadius: 10 } }}>
        <LoginView />
      </ConfigProvider>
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
    <AuthProvider>
      <AuthGate>{children}</AuthGate>
    </AuthProvider>
  );
};
