"use client";

import React, { useState } from "react";
import { Button, Card, Form, Input, Typography, Alert } from "antd";
import {
  BranchesOutlined,
  LockOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
  KeyOutlined,
  ArrowLeftOutlined,
} from "@ant-design/icons";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";
import { authApi } from "../lib/services";

const { Title, Text, Paragraph } = Typography;

type Step = "email" | "password" | "otp";

export const LoginView: React.FC = () => {
  const { requestOtp, verifyOtp, login } = useAuth();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const fail = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");

  const reset = (keepEmail = true) => {
    setError(null);
    setInfo(null);
    setDevOtp(null);
    if (!keepEmail) setEmail("");
  };

  const sendOtp = async (addr: string) => {
    const otp = await requestOtp(addr);
    setDevOtp(otp);
    setStep("otp");
    setInfo("We sent a one-time code to your email.");
  };

  // Step 1 — identify the email, then branch.
  const handleCheckEmail = async (values: { email: string }) => {
    reset();
    setLoading(true);
    const addr = values.email.trim();
    try {
      const res = await authApi.checkEmail(addr);
      if (!res.exists) {
        setError("No active account found for this email. Contact your administrator.");
        return;
      }
      setEmail(addr);
      setHasPassword(res.has_password);
      if (res.has_password) {
        setStep("password");
      } else {
        await sendOtp(addr); // no password set → OTP is the only way in
      }
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const handlePassword = async (values: { password: string }) => {
    reset();
    setLoading(true);
    try {
      await login(email, values.password);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const handleUseOtp = async () => {
    reset();
    setLoading(true);
    try {
      await sendOtp(email);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (values: { code: string }) => {
    reset();
    setLoading(true);
    try {
      await verifyOtp(email, values.code.trim());
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const backToEmail = () => {
    reset(false);
    setStep("email");
  };

  return (
    <div className="min-h-screen w-full flex bg-slate-950 text-slate-100">
      <div className="hidden lg:flex flex-col justify-between w-1/2 p-12 bg-gradient-to-br from-slate-900 via-slate-950 to-blue-950 relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-amber-500/10 blur-3xl animate-pulse" />
        <div className="absolute bottom-0 -left-24 w-96 h-96 rounded-full bg-blue-500/15 blur-3xl" />
        <div className="flex items-center gap-4 relative z-10">
          <div className="flex flex-col justify-center">
            <img src="/label.png" alt="LRGVDC" className="h-11 object-contain brightness-0 invert" />
            <span className="text-[11px] font-bold tracking-widest text-[#3b82f6] uppercase mt-1">
              Work Flow Console
            </span>
          </div>
        </div>
        <div className="relative z-10">
          <Title level={2} className="!text-white !mb-4 max-w-md">
            Municipal agenda management, end to end.
          </Title>
          <Paragraph className="!text-slate-300 text-base max-w-md">
            Draft, route, review, and publish council agendas with department
            workflows, role-based approvals, and a complete audit trail.
          </Paragraph>
          <div className="flex gap-6 mt-8 text-slate-300 text-sm">
            <span className="flex items-center gap-2"><SafetyCertificateOutlined className="text-amber-500" /> OTP or password sign-in</span>
            <span className="flex items-center gap-2"><BranchesOutlined className="text-amber-500" /> Multi-stage approvals</span>
          </div>
        </div>
        <Text className="!text-slate-400 text-xs relative z-10">
          © {new Date().getFullYear()} City of Adelanto · Secure Government Portal
        </Text>
      </div>

      <div className="flex-1 flex items-center justify-center p-6">
        <Card className="w-full max-w-md shadow-2xl border-slate-800" styles={{ body: { padding: 32 } }}>
          <div className="lg:hidden flex items-center justify-center mb-8 bg-white px-4 py-3 rounded-2xl">
            <img src="/label.png" alt="LRGVDC" className="h-10 object-contain" />
          </div>

          <Title level={3} className="!mb-1">Welcome back</Title>
          <Text type="secondary">
            {step === "email" && "Enter your email to continue."}
            {step === "password" && "Enter your password, or use a one-time code."}
            {step === "otp" && "Enter the one-time code we emailed you."}
          </Text>

          {error && <Alert className="!mt-4" type="error" title={error} showIcon closable={{ onClose: () => setError(null) }} />}
          {info && !error && <Alert className="!mt-4" type="success" title={info} showIcon />}
          {devOtp && (
            <Alert className="!mt-3" type="info" showIcon title={<span>Dev code: <strong className="font-mono">{devOtp}</strong></span>} />
          )}

          {/* Step 1 — email */}
          {step === "email" && (
            <Form layout="vertical" onFinish={handleCheckEmail} className="mt-6" requiredMark={false} size="large" initialValues={{ email }}>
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
            <Form layout="vertical" onFinish={handlePassword} className="mt-6" requiredMark={false} size="large">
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
                <a onClick={handleUseOtp}>Sign in with a one-time code instead</a>
              </div>
            </Form>
          )}

          {/* Step 2b — OTP */}
          {step === "otp" && (
            <Form layout="vertical" onFinish={handleVerify} className="mt-6" requiredMark={false} size="large">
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
                <a onClick={handleUseOtp}>Resend code</a>
                {hasPassword && <a onClick={() => { reset(); setStep("password"); }}>Use password instead</a>}
              </div>
            </Form>
          )}

          <Text type="secondary" className="block text-center text-xs mt-4">
            Need access? Contact your department administrator.
          </Text>
        </Card>
      </div>
    </div>
  );
};
