"use client";

import React from "react";
import Link from "next/link";
import { Button, Card, Form, Input, Typography, Alert } from "antd";
import {
  BranchesOutlined,
  LockOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
  KeyOutlined,
  ArrowLeftOutlined,
} from "@ant-design/icons";
import { useLoginFlow } from "../lib/useLoginFlow";
import { ThemeToggle } from "./ThemeToggle";

const { Title, Text, Paragraph } = Typography;

export const LoginView: React.FC = () => {
  // The sequence itself lives in `useLoginFlow`, shared with the admin door.
  const {
    step,
    email,
    hasPassword,
    devOtp,
    loading,
    error,
    info,
    dismissError,
    submitEmail,
    submitPassword,
    submitOtp,
    sendOtp,
    switchToPassword,
    backToEmail,
  } = useLoginFlow();

  return (
    <div className="relative min-h-screen w-full flex bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Above the form column in the stacking order, and clear of the card. */}
      <div className="absolute top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      <div className="hidden lg:flex flex-col justify-between w-1/2 p-12 relative overflow-hidden bg-gradient-to-br from-slate-100 via-white to-indigo-100 dark:from-slate-900 dark:via-slate-950 dark:to-blue-950">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-amber-400/20 dark:bg-amber-500/10 blur-3xl animate-pulse" />
        <div className="absolute bottom-0 -left-24 w-96 h-96 rounded-full bg-indigo-400/20 dark:bg-blue-500/15 blur-3xl" />
        <div className="flex items-center gap-4 relative z-10">
          <div className="flex flex-col justify-center">
            {/* The mark is dark artwork: it reads as-is on the light panel and is
                flipped to white only for the dark one. */}
            <img src="/label.png" alt="LRGVDC" className="h-11 object-contain dark:brightness-0 dark:invert" />
            <span className="text-[11px] font-bold tracking-widest text-[#3b82f6] uppercase mt-1">
              Work Flow Console
            </span>
          </div>
        </div>
        <div className="relative z-10">
          <Title level={2} className="!text-slate-900 dark:!text-white !mb-4 max-w-md">
            Municipal agenda management, end to end.
          </Title>
          <Paragraph className="!text-slate-600 dark:!text-slate-300 text-base max-w-md">
            Draft, route, review, and publish council agendas with department
            workflows, role-based approvals, and a complete audit trail.
          </Paragraph>
          <div className="flex gap-6 mt-8 text-slate-600 dark:text-slate-300 text-sm">
            <span className="flex items-center gap-2"><SafetyCertificateOutlined className="text-amber-500" /> OTP or password sign-in</span>
            <span className="flex items-center gap-2"><BranchesOutlined className="text-amber-500" /> Multi-stage approvals</span>
          </div>
        </div>
        <Text className="!text-slate-500 dark:!text-slate-400 text-xs relative z-10">
          © {new Date().getFullYear()} City of Adelanto · Secure Government Portal
        </Text>
      </div>

      <div className="flex-1 flex items-center justify-center p-6">
        <Card className="w-full max-w-md shadow-2xl border-slate-200 dark:border-slate-800" styles={{ body: { padding: 32 } }}>
          {/* On the dark card the dark mark needs a plate to sit on; on the light
              one it does not. */}
          <div className="lg:hidden flex items-center justify-center mb-8 px-4 py-3 rounded-2xl dark:bg-white">
            <img src="/label.png" alt="LRGVDC" className="h-10 object-contain" />
          </div>

          <Title level={3} className="!mb-1">Welcome back</Title>
          <Text type="secondary">
            {step === "email" && "Enter your email to continue."}
            {step === "password" && "Enter your password, or use a one-time code."}
            {step === "otp" && "Enter the one-time code we emailed you."}
          </Text>

          {error && <Alert className="!mt-4" type="error" title={error} showIcon closable={{ onClose: dismissError }} />}
          {info && !error && <Alert className="!mt-4" type="success" title={info} showIcon />}
          {devOtp && (
            <Alert className="!mt-3" type="info" showIcon title={<span>Dev code: <strong className="font-mono">{devOtp}</strong></span>} />
          )}

          {/* Step 1 — email */}
          {step === "email" && (
            <Form layout="vertical" onFinish={submitEmail} className="mt-6" requiredMark={false} size="large" initialValues={{ email }}>
              <Form.Item name="email" label="Email address" rules={[{ required: true, message: "Please enter your email" }, { type: "email", message: "Enter a valid email" }]}>
                <Input prefix={<MailOutlined className="text-slate-400" />} placeholder="you@adelantoca.gov" autoComplete="username" autoFocus />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={loading} className="!h-11 !font-semibold">
                Continue
              </Button>
            </Form>
          )}

          {/* Step 2a — password */}
          {step === "password" && (
            <Form layout="vertical" onFinish={submitPassword} className="mt-6" requiredMark={false} size="large">
              <div className="text-xs text-slate-500 mb-3">
                <a onClick={backToEmail}><ArrowLeftOutlined /> {email}</a>
              </div>
              <Form.Item name="password" label="Password" rules={[{ required: true, message: "Please enter your password" }]}>
                <Input.Password prefix={<LockOutlined className="text-slate-400" />} placeholder="••••••••" autoComplete="current-password" autoFocus />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={loading} className="!h-11 !font-semibold">
                Sign in
              </Button>
              <div className="text-center mt-3 text-xs">
                <a onClick={sendOtp}>Sign in with a one-time code instead</a>
              </div>
            </Form>
          )}

          {/* Step 2b — OTP */}
          {step === "otp" && (
            <Form layout="vertical" onFinish={submitOtp} className="mt-6" requiredMark={false} size="large">
              <div className="text-xs text-slate-500 mb-3">
                Code sent to <strong>{email}</strong> · <a onClick={backToEmail}>change</a>
              </div>
              <Form.Item name="code" label="One-time code" rules={[{ required: true, message: "Enter the code" }]}>
                <Input prefix={<KeyOutlined className="text-slate-400" />} placeholder="6-digit code" inputMode="numeric" maxLength={8} autoFocus />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={loading} className="!h-11 !font-semibold">
                Verify & sign in
              </Button>
              <div className="flex justify-between mt-3 text-xs">
                <a onClick={sendOtp}>Resend code</a>
                {hasPassword && <a onClick={switchToPassword}>Use password instead</a>}
              </div>
            </Form>
          )}

          <Text type="secondary" className="block text-center text-xs mt-4">
            Need access? Contact your department administrator.
          </Text>
          <div className="text-center text-xs mt-2">
            <Link href="/admin">Administrator sign-in</Link>
          </div>
        </Card>
      </div>
    </div>
  );
};
