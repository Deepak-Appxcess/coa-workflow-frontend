"use client";

import React, { useState } from "react";
import { Modal, Form, Input, Button, Typography, App } from "antd";
import { SafetyCertificateOutlined, LockOutlined } from "@ant-design/icons";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";

const { Paragraph, Text } = Typography;

/**
 * Recommends setting a password to users who signed in via OTP and haven't set one.
 * Shows once per session (until dismissed or a password is set). Because it is
 * gated on `user.has_password`, it reappears on every fresh login until the user
 * sets a password — then it stops for good.
 */
export const PasswordSetupPrompt: React.FC = () => {
  const { user, setPassword } = useAuth();
  const { message } = App.useApp();
  const [dismissed, setDismissed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const open = !!user && !user.has_password && !dismissed;

  const handleSubmit = async (values: { password: string }) => {
    setSaving(true);
    try {
      await setPassword(values.password);
      message.success("Password set — you can now sign in with it too.");
      form.resetFields();
      // user.has_password becomes true after refresh, closing the modal.
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to set password");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={() => setDismissed(true)}
      footer={null}
      mask={{ closable: false }}
      title={
        <span className="flex items-center gap-2">
          <SafetyCertificateOutlined className="text-indigo-500" /> Secure your account
        </span>
      }
    >
      <Paragraph type="secondary" className="!mb-4">
        You signed in with a one-time code. Setting a password is{" "}
        <Text strong>optional but recommended</Text> — it gives you a faster way to sign in next time.
        You can always keep using one-time codes.
      </Paragraph>

      <Form form={form} layout="vertical" onFinish={handleSubmit} requiredMark={false}>
        <Form.Item
          name="password"
          label="New password"
          rules={[{ required: true, message: "Enter a password" }, { min: 6, message: "At least 6 characters" }]}
        >
          <Input.Password prefix={<LockOutlined className="text-slate-400 dark:text-slate-400" />} placeholder="Create a password" autoComplete="new-password" />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="Confirm password"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Confirm your password" },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue("password") === value) return Promise.resolve();
                return Promise.reject(new Error("Passwords do not match"));
              },
            }),
          ]}
        >
          <Input.Password prefix={<LockOutlined className="text-slate-400 dark:text-slate-400" />} placeholder="Re-enter password" autoComplete="new-password" />
        </Form.Item>

        <div className="flex justify-end gap-2 mt-4">
          <Button onClick={() => setDismissed(true)}>Maybe later</Button>
          <Button type="primary" htmlType="submit" loading={saving}>Set password</Button>
        </div>
      </Form>
    </Modal>
  );
};
