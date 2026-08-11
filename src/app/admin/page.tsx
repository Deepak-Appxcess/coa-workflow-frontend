"use client";

import React from "react";
import { AdminLoginView } from "../../components/AdminLoginView";

/**
 * `/admin` — the administrator door.
 *
 * `ClientWrapper` lets this route render itself rather than handing it the staff
 * login gate; `AdminLoginView` covers every state (restoring a session, signing
 * in, signed in without administrator access, and the hand-off to `/`).
 */
export default function AdminPage() {
  return <AdminLoginView />;
}
