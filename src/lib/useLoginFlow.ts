"use client";

import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "./api";
import { authApi } from "./services";

export type LoginStep = "email" | "password" | "otp";

/**
 * The email → password | one-time-code sign-in sequence, without any markup.
 *
 * Both sign-in screens — staff (`LoginView`) and administrator
 * (`AdminLoginView`) — run the identical steps against the identical endpoints.
 * Keeping the sequence here means a change to it (a new step, a different error,
 * a lockout rule) cannot land on one screen and silently miss the other.
 *
 * Neither screen decides who is allowed in: `AuthContext` adopts whoever signs in
 * and the caller gates on the resulting permissions.
 */
export const useLoginFlow = () => {
  const { requestOtp, verifyOtp, login } = useAuth();
  const [step, setStep] = useState<LoginStep>("email");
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

  const requestCode = async (addr: string) => {
    const otp = await requestOtp(addr);
    setDevOtp(otp);
    setStep("otp");
    setInfo("We sent a one-time code to your email.");
  };

  // Step 1 — identify the email, then branch.
  const submitEmail = async (values: { email: string }) => {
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
        await requestCode(addr); // no password set → OTP is the only way in
      }
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const submitPassword = async (values: { password: string }) => {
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

  /** Send a code to the identified email — both "use a code instead" and "resend". */
  const sendOtp = async () => {
    reset();
    setLoading(true);
    try {
      await requestCode(email);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  const submitOtp = async (values: { code: string }) => {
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

  // Not named `usePassword`: a `use`-prefixed value reads as a hook to both
  // humans and the rules-of-hooks lint.
  const switchToPassword = () => {
    reset();
    setStep("password");
  };

  const backToEmail = () => {
    reset(false);
    setStep("email");
  };

  return {
    step,
    email,
    hasPassword,
    devOtp,
    loading,
    error,
    info,
    dismissError: () => setError(null),
    submitEmail,
    submitPassword,
    submitOtp,
    sendOtp,
    switchToPassword,
    backToEmail,
  };
};
