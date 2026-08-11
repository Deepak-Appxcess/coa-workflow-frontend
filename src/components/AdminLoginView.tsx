"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, Form, Input, Spin, Tag, Typography } from "antd";
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  KeyOutlined,
  LockOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
} from "@ant-design/icons";
import { useAuth } from "../context/AuthContext";
import { useLoginFlow } from "../lib/useLoginFlow";
import { isAdministrator } from "../lib/rbac";
import { ThemeToggle } from "./ThemeToggle";

const { Title, Text } = Typography;

/** Where an administrator lands once they are through. */
const WORKSPACE_PATH = "/";

/**
 * Page frame: background, brand, theme switch, footer. Every state of the admin
 * portal renders inside it, so switching the theme mid-sign-in never jumps the
 * layout around.
 */
const AdminShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="relative min-h-screen w-full flex flex-col bg-slate-50 dark:bg-slate-950 transition-colors">
    {/* Decorative wash. Low opacity so it reads as depth in both themes. */}
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -top-32 -right-24 w-[28rem] h-[28rem] rounded-full bg-indigo-500/10 dark:bg-indigo-500/20 blur-3xl" />
      <div className="absolute -bottom-40 -left-24 w-[28rem] h-[28rem] rounded-full bg-amber-400/10 dark:bg-blue-500/15 blur-3xl" />
    </div>

    <header className="relative z-10 flex items-center justify-between gap-3 px-5 sm:px-8 py-4">
      <div className="flex items-center gap-3">
        <img
          src="/label.png"
          alt="LRGVDC"
          className="h-9 object-contain dark:brightness-0 dark:invert"
        />
        <span className="hidden sm:inline text-[11px] font-bold tracking-widest uppercase text-indigo-600 dark:text-indigo-400">
          Admin Console
        </span>
      </div>
      <ThemeToggle />
    </header>

    <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 pb-10">
      <div className="w-full max-w-md">{children}</div>
    </main>

    <footer className="relative z-10 px-5 sm:px-8 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
      © {new Date().getFullYear()} City of Adelanto · Secure Government Portal
    </footer>
  </div>
);

const Centered: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex flex-col items-center gap-3 py-16">{children}</div>
);

/**
 * Administrator sign-in.
 *
 * The credentials and the endpoints are the ordinary ones — there is no separate
 * admin password. What this page adds is a separate *door*: it signs the account
 * in and then checks that it actually administers the organisation, so somebody
 * arriving here with a Reviewer account is told plainly instead of being dropped
 * into a workspace with none of the controls this page advertises.
 */
export const AdminLoginView: React.FC = () => {
  const { loading: authLoading, isAuthenticated, permissions, user, logout } = useAuth();
  const router = useRouter();
  const flow = useLoginFlow();
  const isAdmin = isAdministrator(permissions);

  useEffect(() => {
    if (isAuthenticated && isAdmin) router.replace(WORKSPACE_PATH);
  }, [isAuthenticated, isAdmin, router]);

  // Restoring a session from a stored token.
  if (authLoading) {
    return (
      <AdminShell>
        <Centered>
          <Spin size="large" />
        </Centered>
      </AdminShell>
    );
  }

  // Signed in and entitled — the effect above is already navigating away.
  if (isAuthenticated && isAdmin) {
    return (
      <AdminShell>
        <Centered>
          <Spin size="large" />
          <Text type="secondary">Opening your workspace…</Text>
        </Centered>
      </AdminShell>
    );
  }

  // Signed in, but this account does not administer anything.
  if (isAuthenticated) {
    return (
      <AdminShell>
        <Card styles={{ body: { padding: 32 } }} className="shadow-xl">
          <div className="flex items-center gap-3 mb-4">
            <span className="flex items-center justify-center w-10 h-10 rounded-full bg-rose-500/10 text-rose-500">
              <StopOutlined className="text-lg" />
            </span>
            <Title level={4} className="!mb-0">
              Not an administrator
            </Title>
          </div>
          <Text type="secondary">
            <strong>{user?.email}</strong> is signed in as{" "}
            <Tag className="mx-1">{permissions?.role || user?.role || "Viewer"}</Tag>
            which does not include administrator access. Sign in with an
            administrator account, or continue to your own workspace.
          </Text>
          <div className="flex flex-col sm:flex-row gap-2 mt-6">
            <Button block onClick={logout}>
              Sign in as someone else
            </Button>
            <Button
              block
              type="primary"
              onClick={() => router.replace(WORKSPACE_PATH)}
              icon={<ArrowRightOutlined />}
              iconPosition="end"
            >
              Go to my workspace
            </Button>
          </div>
        </Card>
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <Card styles={{ body: { padding: 32 } }} className="shadow-xl">
        <Tag
          icon={<SafetyCertificateOutlined />}
          color="processing"
          className="!mb-4 !px-3 !py-1 !rounded-full"
        >
          Administrator access
        </Tag>

        <Title level={3} className="!mb-1">
          Admin sign-in
        </Title>
        <Text type="secondary">
          {flow.step === "email" && "Use your administrator email to continue."}
          {flow.step === "password" && "Enter your password, or use a one-time code."}
          {flow.step === "otp" && "Enter the one-time code we emailed you."}
        </Text>

        {flow.error && (
          <Alert
            className="!mt-4"
            type="error"
            title={flow.error}
            showIcon
            closable={{ onClose: flow.dismissError }}
          />
        )}
        {flow.info && !flow.error && (
          <Alert className="!mt-4" type="success" title={flow.info} showIcon />
        )}
        {flow.devOtp && (
          <Alert
            className="!mt-3"
            type="info"
            showIcon
            title={
              <span>
                Dev code: <strong className="font-mono">{flow.devOtp}</strong>
              </span>
            }
          />
        )}

        {/* Step 1 — email */}
        {flow.step === "email" && (
          <Form
            layout="vertical"
            onFinish={flow.submitEmail}
            className="mt-6"
            requiredMark={false}
            size="large"
            initialValues={{ email: flow.email }}
          >
            <Form.Item
              name="email"
              label="Administrator email"
              rules={[
                { required: true, message: "Please enter your email" },
                { type: "email", message: "Enter a valid email" },
              ]}
            >
              <Input
                prefix={<MailOutlined className="text-slate-400" />}
                placeholder="admin@adelantoca.gov"
                autoComplete="username"
                autoFocus
              />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={flow.loading}
              className="!h-11 !font-semibold"
            >
              Continue
            </Button>
          </Form>
        )}

        {/* Step 2a — password */}
        {flow.step === "password" && (
          <Form
            layout="vertical"
            onFinish={flow.submitPassword}
            className="mt-6"
            requiredMark={false}
            size="large"
          >
            <div className="text-xs mb-3">
              <a onClick={flow.backToEmail}>
                <ArrowLeftOutlined /> {flow.email}
              </a>
            </div>
            <Form.Item
              name="password"
              label="Password"
              rules={[{ required: true, message: "Please enter your password" }]}
            >
              <Input.Password
                prefix={<LockOutlined className="text-slate-400" />}
                placeholder="••••••••"
                autoComplete="current-password"
                autoFocus
              />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={flow.loading}
              className="!h-11 !font-semibold"
            >
              Sign in
            </Button>
            <div className="text-center mt-3 text-xs">
              <a onClick={flow.sendOtp}>Sign in with a one-time code instead</a>
            </div>
          </Form>
        )}

        {/* Step 2b — one-time code */}
        {flow.step === "otp" && (
          <Form
            layout="vertical"
            onFinish={flow.submitOtp}
            className="mt-6"
            requiredMark={false}
            size="large"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Code sent to <strong>{flow.email}</strong> ·{" "}
              <a onClick={flow.backToEmail}>change</a>
            </div>
            <Form.Item
              name="code"
              label="One-time code"
              rules={[{ required: true, message: "Enter the code" }]}
            >
              <Input
                prefix={<KeyOutlined className="text-slate-400" />}
                placeholder="6-digit code"
                inputMode="numeric"
                maxLength={8}
                autoFocus
              />
            </Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              block
              loading={flow.loading}
              className="!h-11 !font-semibold"
            >
              Verify &amp; sign in
            </Button>
            <div className="flex justify-between mt-3 text-xs">
              <a onClick={flow.sendOtp}>Resend code</a>
              {flow.hasPassword && <a onClick={flow.switchToPassword}>Use password instead</a>}
            </div>
          </Form>
        )}

        <div className="border-t border-slate-200 dark:border-slate-800 mt-6 pt-4 text-center text-xs text-slate-500 dark:text-slate-400">
          Not an administrator? <Link href="/">Use the standard sign-in</Link>
        </div>
      </Card>
    </AdminShell>
  );
};
