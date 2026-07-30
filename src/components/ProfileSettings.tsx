"use client";

import React, { useEffect, useState } from "react";
import { Modal, Tabs, Form, Input, Button, Avatar, Upload, App, Tag } from "antd";
import type { UploadProps } from "antd";
import { UserOutlined, LockOutlined, PhoneOutlined, CameraOutlined, DeleteOutlined } from "@ant-design/icons";
import { useAuth } from "../context/AuthContext";
import { filesApi, uploadToS3 } from "../lib/services";
import { ApiError } from "../lib/api";

export const ProfileSettings: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { user, updateProfile, setPassword, changePassword } = useAuth();
  const { message } = App.useApp();
  const [profileForm] = Form.useForm();
  const [pwdForm] = Form.useForm();
  const [avatarKey, setAvatarKey] = useState<string | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  // True when the user chose "Remove photo" — saved as an explicit avatar_key: null.
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (open && user) {
      profileForm.setFieldsValue({ first_name: user.first_name, last_name: user.last_name, phone: user.phone || "" });
      pwdForm.resetFields();
      setAvatarKey(null);
      setAvatarPreview(user.avatar_url || null);
      setAvatarRemoved(false);
    }
  }, [open, user, profileForm, pwdForm]);

  const uploadAvatar: UploadProps["customRequest"] = async ({ file, onSuccess, onError }) => {
    const f = file as File;
    if (!f.type.startsWith("image/")) {
      message.error("Please choose an image file");
      onError?.(new Error("not an image"));
      return;
    }
    setUploading(true);
    try {
      const presign = await filesApi.presignUpload(f.name, f.type || "image/png", "avatars");
      await uploadToS3(presign.upload_url, f);
      setAvatarKey(presign.key);
      setAvatarPreview(URL.createObjectURL(f));
      setAvatarRemoved(false);
      message.success("Avatar uploaded — click Save profile to apply.");
      onSuccess?.({});
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Avatar upload failed (is S3 configured?)");
      onError?.(new Error("upload failed"));
    } finally {
      setUploading(false);
    }
  };

  const saveProfile = async (vals: { first_name: string; last_name: string; phone?: string }) => {
    setSavingProfile(true);
    try {
      await updateProfile({
        first_name: vals.first_name,
        last_name: vals.last_name,
        phone: vals.phone || null,
        ...(avatarKey ? { avatar_key: avatarKey } : avatarRemoved ? { avatar_key: null } : {}),
      });
      message.success("Profile updated");
      onClose();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const savePassword = async (vals: { current?: string; password: string }) => {
    setSavingPwd(true);
    try {
      if (user?.has_password) await changePassword(vals.current || "", vals.password);
      else await setPassword(vals.password);
      message.success("Password updated");
      pwdForm.resetFields();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to update password");
    } finally {
      setSavingPwd(false);
    }
  };

  const initials = user ? `${user.first_name?.[0] ?? ""}${user.last_name?.[0] ?? ""}`.toUpperCase() : "";

  const profileTab = (
    <Form form={profileForm} layout="vertical" onFinish={saveProfile} requiredMark={false} className="pt-2">
      <div className="flex items-center gap-4 mb-4">
        <Avatar size={72} src={avatarPreview || undefined} className="bg-indigo-500 text-white text-2xl">
          {!avatarPreview && (initials || <UserOutlined />)}
        </Avatar>
        <div>
          <div className="flex items-center gap-2">
            <Upload customRequest={uploadAvatar} showUploadList={false} accept="image/*">
              <Button icon={<CameraOutlined />} loading={uploading}>Change avatar</Button>
            </Upload>
            {avatarPreview && (
              <Button
                danger
                type="text"
                icon={<DeleteOutlined />}
                onClick={() => {
                  setAvatarPreview(null);
                  setAvatarKey(null);
                  setAvatarRemoved(true);
                }}
              >
                Remove
              </Button>
            )}
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-400 mt-1">
            {avatarRemoved
              ? "Photo will be removed when you save."
              : "PNG or JPG, stored securely in S3."}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Form.Item name="first_name" label="First name" rules={[{ required: true, message: "First name" }]}>
          <Input placeholder="First name" />
        </Form.Item>
        <Form.Item name="last_name" label="Last name" rules={[{ required: true, message: "Last name" }]}>
          <Input placeholder="Last name" />
        </Form.Item>
      </div>
      <Form.Item name="phone" label="Phone number">
        <Input prefix={<PhoneOutlined className="text-slate-400 dark:text-slate-400" />} placeholder="+1 (555) 123-4567" />
      </Form.Item>

      <div className="grid grid-cols-2 gap-3 mb-2">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Email</div>
          <Input value={user?.email} disabled />
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mb-1">Role</div>
          <div className="h-8 flex items-center"><Tag color="blue">{user?.is_superuser ? "Super Admin" : user?.role}</Tag></div>
        </div>
      </div>

      <div className="flex justify-end gap-2 mt-4">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={savingProfile}>Save profile</Button>
      </div>
    </Form>
  );

  const securityTab = (
    <Form form={pwdForm} layout="vertical" onFinish={savePassword} requiredMark={false} className="pt-2">
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
        {user?.has_password
          ? "Change your password."
          : "You sign in with one-time codes. Set a password to also enable password login."}
      </p>
      {user?.has_password && (
        <Form.Item name="current" label="Current password" rules={[{ required: true, message: "Enter current password" }]}>
          <Input.Password prefix={<LockOutlined className="text-slate-400 dark:text-slate-400" />} placeholder="Current password" autoComplete="current-password" />
        </Form.Item>
      )}
      <Form.Item name="password" label="New password" rules={[{ required: true, message: "Enter a password" }, { min: 6, message: "At least 6 characters" }]}>
        <Input.Password prefix={<LockOutlined className="text-slate-400 dark:text-slate-400" />} placeholder="New password" autoComplete="new-password" />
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
      <div className="flex justify-end mt-4">
        <Button type="primary" htmlType="submit" loading={savingPwd}>
          {user?.has_password ? "Update password" : "Set password"}
        </Button>
      </div>
    </Form>
  );

  return (
    <Modal open={open} onCancel={onClose} footer={null} title="Profile Settings" width={560} destroyOnHidden>
      <Tabs
        items={[
          { key: "profile", label: "Profile", children: profileTab },
          { key: "security", label: "Security", children: securityTab },
        ]}
      />
    </Modal>
  );
};
