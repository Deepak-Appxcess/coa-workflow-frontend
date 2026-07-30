"use client";

import React, { useState } from "react";
import { Upload, Button, Empty, Popconfirm, Tag, App } from "antd";
import type { UploadProps } from "antd";
import {
  InboxOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  FileOutlined,
  VideoCameraOutlined,
  SoundOutlined,
  PictureOutlined,
  DeleteOutlined,
  DownloadOutlined,
} from "@ant-design/icons";
import { Attachment } from "../data/mockData";
import { agendaApi, filesApi, uploadToS3 } from "../lib/services";
import { API_BASE, ApiError } from "../lib/api";

// A PDF by kind or by filename — an upload whose kind was never classified still
// needs the accessible-PDF actions.
const isPdf = (att: Attachment): boolean =>
  att.kind === "PDF" || att.type === "PDF" || /\.pdf$/i.test(att.name || "");

const { Dragger } = Upload;

function kindOf(file: File): string {
  const t = (file.type || "").toLowerCase();
  if (t.startsWith("video/")) return "Video";
  if (t.startsWith("audio/")) return "Audio";
  if (t === "application/pdf") return "PDF";
  if (t.startsWith("image/")) return "Image";
  if (/word|excel|spreadsheet|presentation|document|csv|text/.test(t)) return "Document";
  return "Other";
}

const KindIcon: React.FC<{ kind?: string }> = ({ kind }) => {
  const cls = "text-2xl";
  if (kind === "Video") return <VideoCameraOutlined className={`${cls} text-fuchsia-500`} />;
  if (kind === "Audio") return <SoundOutlined className={`${cls} text-emerald-500`} />;
  if (kind === "PDF") return <FilePdfOutlined className={`${cls} text-rose-500`} />;
  if (kind === "Image") return <PictureOutlined className={`${cls} text-sky-500`} />;
  if (kind === "Document") {
    return <FileWordOutlined className={`${cls} text-blue-500`} />;
  }
  return <FileOutlined className={`${cls} text-slate-400 dark:text-slate-400`} />;
};

import { RemediationWorkbench } from "./RemediationWorkbench";

interface Props {
  itemId: string;
  attachments: Attachment[];
  canEdit: boolean;
  onChanged: () => void | Promise<unknown>;
}

export const MediaManager: React.FC<Props> = ({ itemId, attachments, canEdit, onChanged }) => {
  const { message } = App.useApp();
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [remediatingAttachment, setRemediatingAttachment] = useState<Attachment | null>(null);

  const customRequest: UploadProps["customRequest"] = async ({ file, onSuccess, onError }) => {
    const f = file as File;
    setUploading(true);
    setUploadPercent(0);
    try {
      const presign = await filesApi.presignUpload(f.name, f.type || "application/octet-stream", "agenda");
      await uploadToS3(presign.upload_url, f, (percent) => {
        setUploadPercent(percent);
      });
      await agendaApi.addAttachment(Number(itemId), {
        name: f.name,
        file_key: presign.key,
        content_type: f.type || undefined,
        size_bytes: f.size,
        kind: kindOf(f),
      });
      message.success(`Uploaded ${f.name}`);
      onSuccess?.({});
      await onChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Upload failed";
      message.error(msg);
      onError?.(new Error(msg));
    } finally {
      setUploading(false);
    }
  };

  const remove = async (att: Attachment) => {
    try {
      await agendaApi.deleteAttachment(Number(itemId), Number(att.id));
      message.success("Removed");
      await onChanged();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Failed to remove");
    }
  };

  const renderAccessibilityBadges = (att: Attachment) => {
    if (att.kind !== "PDF") return null;

    const status = att.preflightStatus;
    const remStatus = att.remediationStatus;

    let statusTag = null;
    if (status === "Green") {
      statusTag = <Tag color="success" className="m-0 text-[8px] uppercase font-bold">Accessible</Tag>;
    } else if (status === "Amber") {
      statusTag = <Tag color="warning" className="m-0 text-[8px] uppercase font-bold">Review Needed</Tag>;
    } else if (status === "Red") {
      statusTag = <Tag color="error" className="m-0 text-[8px] uppercase font-bold">Needs OCR</Tag>;
    } else {
      statusTag = <Tag color="default" className="m-0 text-[8px] uppercase font-bold">Checking ADA</Tag>;
    }

    let remTag = null;
    if (remStatus === "Approved") {
      remTag = <Tag color="green" className="m-0 text-[8px] uppercase font-bold">ADA Approved</Tag>;
    } else if (remStatus === "Remediated") {
      remTag = <Tag color="cyan" className="m-0 text-[8px] uppercase font-bold">ADA Remediated</Tag>;
    } else if (remStatus === "In Progress") {
      remTag = <Tag color="processing" className="m-0 text-[8px] uppercase font-bold">In Progress</Tag>;
    } else if (remStatus === "Pending") {
      remTag = <Tag color="default" className="m-0 text-[8px] uppercase font-bold">ADA Pending</Tag>;
    }

    return (
      <div className="flex flex-wrap gap-1 mt-1">
        {statusTag}
        {remTag}
      </div>
    );
  };

  const media = attachments.filter((a) => a.kind === "Video" || a.kind === "Audio" || a.kind === "Image");
  const docs = attachments.filter((a) => !media.includes(a));

  return (
    <div className="space-y-4">
      {canEdit && (
        <Dragger
          customRequest={customRequest}
          showUploadList={false}
          multiple
          disabled={uploading}
          accept="application/pdf,.pdf"
          beforeUpload={(file) => {
            const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
            if (!isPdf) {
              message.error(`"${file.name}" is not a PDF. Only PDF files can be attached.`);
              return Upload.LIST_IGNORE;
            }
            return true;
          }}
        >
          <p className="ant-upload-drag-icon"><InboxOutlined className="!text-indigo-500" /></p>
          <p className="ant-upload-text font-semibold">Click or drag PDF files here</p>
          <p className="ant-upload-hint text-xs">PDF only — attached PDFs are appended continuously after the agenda when it is published.</p>
        </Dragger>
      )}

      {uploading && (
        <div className="p-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl space-y-2 shadow-sm animate-fadeIn">
          <div className="flex justify-between items-center text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-350">Uploading file to S3...</span>
            <span className="font-bold text-indigo-600 dark:text-indigo-400">{uploadPercent}%</span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
            <div 
              className="bg-indigo-600 dark:bg-indigo-500 h-full rounded-full transition-all duration-300 ease-out"
              style={{ width: `${uploadPercent}%` }}
            />
          </div>
        </div>
      )}

      {attachments.length === 0 && !canEdit && <Empty description="No media or documents attached" />}

      {/* Playable / viewable media */}
      {media.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {media.map((att) => (
            <div key={att.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="bg-slate-900 flex items-center justify-center">
                {att.kind === "Video" && att.downloadUrl && (
                  <video controls className="w-full max-h-56 bg-black" src={att.downloadUrl} />
                )}
                {att.kind === "Image" && att.downloadUrl && (
                  <img className="w-full max-h-56 object-contain bg-slate-100 dark:bg-slate-950" src={att.downloadUrl} alt={att.name} />
                )}
                {att.kind === "Audio" && (
                  <div className="w-full p-4 bg-slate-50 dark:bg-slate-950">
                    {att.downloadUrl ? <audio controls className="w-full" src={att.downloadUrl} /> : <span className="text-xs text-slate-400 dark:text-slate-400">Preview unavailable</span>}
                  </div>
                )}
                {!att.downloadUrl && att.kind !== "Audio" && (
                  <div className="p-8 text-xs text-slate-400 dark:text-slate-400">Preview unavailable (S3 not configured)</div>
                )}
              </div>
              <div className="flex items-center justify-between px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <KindIcon kind={att.kind} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate text-slate-800 dark:text-slate-200">{att.name}</div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-400">{att.kind} • {att.size}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {att.downloadUrl && (
                    <Button type="text" size="small" icon={<DownloadOutlined />} href={att.downloadUrl} target="_blank" />
                  )}
                  {canEdit && (
                    <Popconfirm title="Remove this file?" okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => remove(att)}>
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Documents */}
      {docs.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {docs.map((att) => (
            <div key={att.id} className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center justify-between bg-slate-50 dark:bg-slate-900">
              <div className="flex items-center gap-3 min-w-0">
                <KindIcon kind={att.kind} />
                <div className="min-w-0">
                  <div className="font-semibold text-xs truncate text-slate-800 dark:text-slate-200">{att.name}</div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-400">
                    <Tag className="m-0 mr-1">{att.kind}</Tag>
                    {att.size}
                    {renderAccessibilityBadges(att)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {isPdf(att) ? (
                  <>
                    {/* The file exactly as uploaded. */}
                    <Button
                      type="link"
                      size="small"
                      href={`${API_BASE}/api/agenda/public/published/attachments/${att.id}/original-pdf`}
                      target="_blank"
                    >
                      Original PDF
                    </Button>
                    {/* Same pages, with a title, a declared language and text you can copy. */}
                    <Button
                      type="link"
                      size="small"
                      href={`${API_BASE}/api/agenda/public/published/attachments/${att.id}/accessible-pdf`}
                      target="_blank"
                      className="text-emerald-600 hover:text-emerald-500 font-bold"
                    >
                      ADA PDF
                    </Button>
                  </>
                ) : (
                  att.downloadUrl && <Button type="link" size="small" href={att.downloadUrl} target="_blank">Open</Button>
                )}
                {isPdf(att) && (
                  <Button
                    type="link"
                    size="small"
                    onClick={() => setRemediatingAttachment(att)}
                    className="text-indigo-600 hover:text-indigo-500 font-bold"
                  >
                    Remediate
                  </Button>
                )}
                {canEdit && (
                  <Popconfirm title="Remove this file?" okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => remove(att)}>
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {remediatingAttachment && (
        <RemediationWorkbench
          itemId={itemId}
          attachment={remediatingAttachment}
          visible={remediatingAttachment !== null}
          onClose={(updated) => {
            setRemediatingAttachment(null);
            if (updated) {
              onChanged();
            }
          }}
        />
      )}
    </div>
  );
};
