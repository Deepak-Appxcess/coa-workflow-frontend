"use client";

import React from "react";
import { Button, Tooltip } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { useApp } from "../context/AppContext";

/**
 * The application's Back control, in the header beside the breadcrumb.
 *
 * One control rather than a button per screen: every feature then has a Back in
 * the same place, doing the same thing, including the screens that never grew one
 * of their own. `goBack` knows the two levels the app navigates — an open agenda,
 * department or workflow closes first, and only then does Back leave the module.
 *
 * Disabled rather than hidden when there is nowhere to go: a control that comes
 * and goes shifts the breadcrumb sideways under the reader's cursor, and a greyed
 * arrow says "you are at the start" more clearly than an absence does.
 */
export const BackButton: React.FC = () => {
  const { canGoBack, goBack } = useApp();

  return (
    <Tooltip title={canGoBack ? "Back" : "Nothing to go back to"}>
      {/* The span keeps the tooltip working over a disabled button, which
          otherwise swallows the pointer events the tooltip listens for. */}
      <span className="inline-flex shrink-0">
        <Button
          type="text"
          shape="circle"
          aria-label="Go back"
          disabled={!canGoBack}
          onClick={goBack}
          icon={<ArrowLeftOutlined className="text-lg" />}
        />
      </span>
    </Tooltip>
  );
};
