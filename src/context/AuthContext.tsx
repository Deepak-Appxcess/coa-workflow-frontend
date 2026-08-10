"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { tokenStore } from "../lib/api";
import { ApiPermissions, ApiUser, authApi } from "../lib/services";
import { fallbackPermissions } from "../lib/rbac";

interface AuthContextType {
  user: ApiUser | null;
  /**
   * What the server says this user may open and do. Never null once a user is
   * signed in: until `/auth/permissions` answers it holds the locally-derived
   * fallback, so gates render immediately instead of flashing an empty shell.
   */
  permissions: ApiPermissions | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  requestOtp: (email: string) => Promise<string | null>;
  verifyOtp: (email: string, code: string) => Promise<void>;
  setPassword: (newPassword: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateProfile: (body: { first_name?: string; last_name?: string; phone?: string | null; avatar_key?: string | null }) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [permissions, setPermissions] = useState<ApiPermissions | null>(null);
  const [loading, setLoading] = useState(true);

  // Adopt a user and immediately publish a usable permission envelope: the local
  // fallback first so nothing renders ungated, then the server's answer, which is
  // authoritative and wins if the two ever differ.
  const adoptUser = useCallback(async (next: ApiUser) => {
    setUser(next);
    setPermissions(fallbackPermissions(next));
    try {
      setPermissions(await authApi.permissions());
    } catch {
      // Keep the fallback; the API still enforces the real rules on every call.
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!tokenStore.access) {
        setLoading(false);
        return;
      }
      try {
        const me = await authApi.me();
        if (active) await adoptUser(me);
      } catch {
        tokenStore.clear();
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [adoptUser]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login(email, password);
    tokenStore.set(res.access_token, res.refresh_token);
    await adoptUser(res.user);
  }, [adoptUser]);

  // Returns the dev OTP (debug mode) so it can be shown during local testing.
  const requestOtp = useCallback(async (email: string) => {
    const res = await authApi.requestOtp(email);
    return res.dev_otp;
  }, []);

  const verifyOtp = useCallback(async (email: string, code: string) => {
    const res = await authApi.verifyOtp(email, code);
    tokenStore.set(res.access_token, res.refresh_token);
    await adoptUser(res.user);
  }, [adoptUser]);

  const refreshUser = useCallback(async () => {
    const me = await authApi.me();
    await adoptUser(me);
  }, [adoptUser]);

  const setPassword = useCallback(async (newPassword: string) => {
    await authApi.setPassword(newPassword);
    await refreshUser();
  }, [refreshUser]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await authApi.changePassword(currentPassword, newPassword);
    await refreshUser();
  }, [refreshUser]);

  const updateProfile = useCallback(
    async (body: { first_name?: string; last_name?: string; phone?: string | null; avatar_key?: string | null }) => {
      const updated = await authApi.updateProfile(body);
      setUser(updated);
    },
    []
  );

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setPermissions(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, permissions, loading, isAuthenticated: !!user, login, requestOtp, verifyOtp, setPassword, changePassword, updateProfile, refreshUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
};
