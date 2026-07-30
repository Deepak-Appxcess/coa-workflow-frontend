"use client";

import React, { useState, useEffect } from "react";
import {
  Drawer,
  Button,
  Select,
  Input,
  Space,
  Card,
  Alert,
  Spin,
  Empty,
  Badge,
  Tooltip,
  Divider,
  Tag,
  App,
} from "antd";
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  PlusOutlined,
  DeleteOutlined,
  SaveOutlined,
  CheckCircleOutlined,
  ReloadOutlined,
  TranslationOutlined,
  FileSearchOutlined,
} from "@ant-design/icons";
import { Attachment, ReadingBlock } from "../data/mockData";
import { agendaApi } from "../lib/services";
import { ApiError } from "../lib/api";

const { TextArea } = Input;
const { Option } = Select;

interface Props {
  itemId: string;
  attachment: Attachment;
  visible: boolean;
  onClose: (updatedAttachment?: Attachment) => void;
}

export const RemediationWorkbench: React.FC<Props> = ({
  itemId,
  attachment,
  visible,
  onClose,
}) => {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ocrRunning, setOcrRunning] = useState(false);
  
  const [preflightReport, setPreflightReport] = useState<any>(null);
  const [blocks, setBlocks] = useState<ReadingBlock[]>([]);
  const [validationReport, setValidationReport] = useState<any>({ errors: [], warnings: [], is_valid: true });
  const [remediationStatus, setRemediationStatus] = useState<string>("Pending");

  // Load accessibility details
  const loadAccessibility = async () => {
    setLoading(true);
    try {
      const res = await agendaApi.getAccessibility(Number(itemId), Number(attachment.id));
      setPreflightReport(res.preflight_report);
      setBlocks(res.reading_order || []);
      setValidationReport(res.accessibility_report || { errors: [], warnings: [], is_valid: true });
      setRemediationStatus(res.remediation_status || "Pending");
    } catch (err) {
      message.error("Failed to load accessibility data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      loadAccessibility();
    }
  }, [visible, itemId, attachment.id]);

  // Run Real-Time Validation
  const runLocalValidation = (currentBlocks: ReadingBlock[]) => {
    const errors: any[] = [];
    const warnings: any[] = [];

    // 1. Heading check: Single H1
    const h1Count = currentBlocks.filter((b) => b.type === "h1").length;
    if (h1Count > 1) {
      errors.push({
        rule: "Single H1 Title",
        message: `Found ${h1Count} H1 elements. Standalone transcripts must have exactly one H1.`,
        standard: "WCAG 1.3.1 (Info & Relationships)",
      });
    } else if (h1Count === 0) {
      warnings.push({
        rule: "Missing H1",
        message: "No H1 heading found. Add an H1 heading for the document title.",
        standard: "WCAG 1.3.1",
      });
    }

    // 2. Heading hierarchy checks: no skips
    let lastHeading: number | null = null;
    currentBlocks.forEach((b) => {
      if (["h1", "h2", "h3", "h4"].includes(b.type)) {
        const lvl = parseInt(b.type.slice(1));
        if (lastHeading !== null && lvl - lastHeading > 1) {
          warnings.push({
            rule: "Skipped Heading Level",
            message: `Skipped level from H${lastHeading} directly to H${lvl} (Block text: "${b.text.slice(0, 25)}...")`,
            standard: "WCAG 1.3.1",
          });
        }
        lastHeading = lvl;
      }
    });

    // 3. Image check
    currentBlocks.forEach((b, idx) => {
      if (b.type === "image" && !b.isDecorative && !b.altText?.trim()) {
        errors.push({
          rule: "Missing Image Alt Text",
          message: `Image at position ${idx + 1} has no alternative description.`,
          standard: "WCAG 1.1.1 (Non-text Content)",
        });
      }
    });

    // 4. Vague links check
    const vaguePatterns = /\b(click here|read more|more info|download|here|link)\b/i;
    currentBlocks.forEach((b) => {
      if (b.type === "p" && vaguePatterns.test(b.text)) {
        warnings.push({
          rule: "Vague Link Reference",
          message: `Link context has generic labels (e.g. "click here"). Make it descriptive.`,
          standard: "WCAG 2.4.4 (Link Purpose)",
        });
      }
    });

    setValidationReport({ errors, warnings, is_valid: errors.length === 0 });
  };

  const handleBlockChange = (index: number, key: keyof ReadingBlock, val: any) => {
    const updated = [...blocks];
    updated[index] = { ...updated[index], [key]: val };
    setBlocks(updated);
    runLocalValidation(updated);
  };

  const handleTableChange = (blockIdx: number, rowIdx: number, colIdx: number, val: string) => {
    const updated = [...blocks];
    const tableBlock = { ...updated[blockIdx] };
    if (tableBlock.tableData) {
      const newGrid = tableBlock.tableData.map((row, rIdx) => 
        row.map((cell, cIdx) => (rIdx === rowIdx && cIdx === colIdx ? val : cell))
      );
      tableBlock.tableData = newGrid;
      updated[blockIdx] = tableBlock;
      setBlocks(updated);
    }
  };

  const moveBlock = (index: number, dir: "up" | "down") => {
    if (dir === "up" && index === 0) return;
    if (dir === "down" && index === blocks.length - 1) return;
    
    const targetIdx = dir === "up" ? index - 1 : index + 1;
    const updated = [...blocks];
    const temp = updated[index];
    updated[index] = updated[targetIdx];
    updated[targetIdx] = temp;
    
    setBlocks(updated);
    runLocalValidation(updated);
  };

  const addBlock = (index: number) => {
    const updated = [...blocks];
    const newBlock: ReadingBlock = {
      id: `custom_${Date.now()}`,
      type: "p",
      text: "New text block contents...",
      page: blocks[index]?.page || 1,
      bbox: [50, 400, 500, 100],
    };
    updated.splice(index + 1, 0, newBlock);
    setBlocks(updated);
    runLocalValidation(updated);
  };

  const deleteBlock = (index: number) => {
    const updated = blocks.filter((_, idx) => idx !== index);
    setBlocks(updated);
    runLocalValidation(updated);
  };

  // Run OCR Check
  const runOcr = async () => {
    setOcrRunning(true);
    try {
      message.loading("Running document layout OCR recognition...", 0);
      const res = await agendaApi.triggerOcr(Number(itemId), Number(attachment.id));
      message.destroy();
      message.success("OCR layout extracted successfully!");
      setBlocks(res.reading_order || []);
      setRemediationStatus(res.remediation_status || "In Progress");
      setPreflightReport(res.preflight_report);
      runLocalValidation(res.reading_order || []);
    } catch (err) {
      message.destroy();
      message.error("OCR failed.");
    } finally {
      setOcrRunning(false);
    }
  };

  // Save changes
  const saveRemediation = async (statusArg: "In Progress" | "Approved") => {
    setSaving(true);
    try {
      const res = await agendaApi.remediate(Number(itemId), Number(attachment.id), {
        reading_order: blocks,
        remediation_status: statusArg,
      });
      message.success(statusArg === "Approved" ? "ADA Transcript Approved & Published!" : "Draft Saved.");
      onClose(res as any);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      title={
        <div className="flex justify-between items-center w-full pr-8">
          <div>
            <span className="font-bold text-slate-800 dark:text-slate-200">ADA Remediation Workbench</span>
            <span className="text-xs text-slate-400 block font-normal">{attachment.name}</span>
          </div>
          <Space>
            {preflightReport && !preflightReport.has_selectable_text && (
              <Button
                type="dashed"
                icon={<TranslationOutlined />}
                onClick={runOcr}
                loading={ocrRunning}
                disabled={loading}
              >
                Run OCR
              </Button>
            )}
            <Button
              type="default"
              icon={<SaveOutlined />}
              onClick={() => saveRemediation("In Progress")}
              loading={saving}
              disabled={loading}
            >
              Save Draft
            </Button>
            <Button
              type="primary"
              icon={<CheckCircleOutlined />}
              onClick={() => saveRemediation("Approved")}
              loading={saving}
              disabled={loading || !validationReport.is_valid}
              className="bg-emerald-600 hover:bg-emerald-500 border-none"
            >
              Approve ADA View
            </Button>
          </Space>
        </div>
      }
      placement="right"
      width="100%"
      onClose={() => onClose()}
      open={visible}
      destroyOnClose
      styles={{ body: { padding: 0 } }}
    >
      {loading ? (
        <div className="flex flex-col h-full items-center justify-center bg-slate-50 dark:bg-slate-950">
          <Spin size="large" />
          <div className="text-xs text-slate-400 mt-4">Loading PDF document blocks...</div>
        </div>
      ) : (
        <div className="flex h-full bg-slate-100 dark:bg-slate-950 overflow-hidden">
          {/* LEFT: PDF viewer */}
          <div className="w-[50%] h-full border-r border-slate-200 dark:border-slate-800 bg-slate-300">
            {attachment.downloadUrl ? (
              <iframe
                title="PDF Attachment Viewer"
                src={`${attachment.downloadUrl}#toolbar=1`}
                className="w-full h-full border-none"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-slate-400">
                PDF Preview unavailable (S3 not configured)
              </div>
            )}
          </div>

          {/* RIGHT: Remediation Blocks */}
          <div className="w-[50%] h-full flex flex-col overflow-hidden bg-white dark:bg-slate-900">
            {/* Real-time Accessibility Checker Dashboard */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">ACCESSIBILITY CHECKER</span>
                <Badge
                  status={validationReport.is_valid ? "success" : "error"}
                  text={
                    <span className="text-xs font-semibold">
                      {validationReport.is_valid ? "Compliant (WCAG 2.1 AA)" : "Issues Detected"}
                    </span>
                  }
                />
              </div>

              {validationReport.errors.length === 0 && validationReport.warnings.length === 0 ? (
                <Alert
                  type="success"
                  showIcon
                  title={<span className="text-xs font-semibold">No issues found. Document is highly accessible.</span>}
                />
              ) : (
                <div className="space-y-1.5 max-h-24 overflow-y-auto">
                  {validationReport.errors.map((err: any, idx: number) => (
                    <Alert
                      key={`err-${idx}`}
                      type="error"
                      showIcon
                      title={
                        <div className="text-xs">
                          <strong>{err.rule}</strong>: {err.message} <Tag className="m-0 ml-1 text-[9px] py-0">{err.standard}</Tag>
                        </div>
                      }
                      className="py-1 px-2.5"
                    />
                  ))}
                  {validationReport.warnings.map((warn: any, idx: number) => (
                    <Alert
                      key={`warn-${idx}`}
                      type="warning"
                      showIcon
                      title={
                        <div className="text-xs">
                          <strong>{warn.rule}</strong>: {warn.message} <Tag className="m-0 ml-1 text-[9px] py-0">{warn.standard}</Tag>
                        </div>
                      }
                      className="py-1 px-2.5"
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Blocks List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {blocks.length === 0 ? (
                <Empty description="No readable elements detected. Try running OCR for scanned PDFs." className="my-16" />
              ) : (
                blocks.map((block, idx) => (
                  <Card
                    key={block.id}
                    size="small"
                    className="hover:shadow-md transition-shadow border-slate-200 dark:border-slate-800 ring-1 ring-slate-100 dark:ring-slate-900 bg-white dark:bg-slate-900"
                    title={
                      <div className="flex justify-between items-center">
                        <Space>
                          <Tag className="m-0 font-mono">#{idx + 1}</Tag>
                          <Tag className="m-0">Page {block.page}</Tag>
                        </Space>
                        <Space size={4}>
                          <Tooltip title="Move Up">
                            <Button size="small" icon={<ArrowUpOutlined />} onClick={() => moveBlock(idx, "up")} disabled={idx === 0} />
                          </Tooltip>
                          <Tooltip title="Move Down">
                            <Button size="small" icon={<ArrowDownOutlined />} onClick={() => moveBlock(idx, "down")} disabled={idx === blocks.length - 1} />
                          </Tooltip>
                          <Tooltip title="Add block below">
                            <Button size="small" icon={<PlusOutlined />} onClick={() => addBlock(idx)} />
                          </Tooltip>
                          <Tooltip title="Delete Block">
                            <Button size="small" danger icon={<DeleteOutlined />} onClick={() => deleteBlock(idx)} />
                          </Tooltip>
                        </Space>
                      </div>
                    }
                  >
                    <div className="space-y-3">
                      <div className="flex gap-2 items-center">
                        <span className="text-xs text-slate-500 font-semibold shrink-0">Block Tag:</span>
                        <Select
                          value={block.type}
                          onChange={(val) => handleBlockChange(idx, "type", val)}
                          size="small"
                          className="w-36"
                        >
                          <Option value="h1">Heading 1 (H1)</Option>
                          <Option value="h2">Heading 2 (H2)</Option>
                          <Option value="h3">Heading 3 (H3)</Option>
                          <Option value="h4">Heading 4 (H4)</Option>
                          <Option value="p">Paragraph (P)</Option>
                          <Option value="list-item">List Item (LI)</Option>
                          <Option value="image">Image / Graphic</Option>
                          <Option value="table">Data Table</Option>
                          <Option value="header">Page Header</Option>
                          <Option value="footer">Page Footer</Option>
                        </Select>
                      </div>

                      {/* Text editor */}
                      {block.type !== "table" && block.type !== "image" && (
                        <TextArea
                          value={block.text}
                          onChange={(e) => handleBlockChange(idx, "text", e.target.value)}
                          autoSize={{ minRows: 2, maxRows: 6 }}
                          className="text-xs font-serif text-slate-800 dark:text-slate-200"
                        />
                      )}

                      {/* Image Alt editor */}
                      {block.type === "image" && (
                        <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-2 border border-slate-200 dark:border-slate-700">
                          <div className="flex gap-2 items-center">
                            <input
                              type="checkbox"
                              checked={block.isDecorative || false}
                              onChange={(e) => handleBlockChange(idx, "isDecorative", e.target.checked)}
                              id={`dec-${block.id}`}
                            />
                            <label htmlFor={`dec-${block.id}`} className="text-xs text-slate-600 dark:text-slate-350 cursor-pointer">
                              Mark as Decorative (Screen readers skip it)
                            </label>
                          </div>
                          {!block.isDecorative && (
                            <div>
                              <div className="text-[10px] text-slate-500 font-semibold mb-1">IMAGE ALTERNATIVE TEXT (WCAG 1.1.1)</div>
                              <TextArea
                                placeholder="Describe the informational contents of this graphic..."
                                value={block.altText || ""}
                                onChange={(e) => handleBlockChange(idx, "altText", e.target.value)}
                                autoSize={{ minRows: 2, maxRows: 3 }}
                                className="text-xs"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Table Grid editor */}
                      {block.type === "table" && (
                        <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-lg space-y-2 border border-slate-200 dark:border-slate-700 overflow-x-auto">
                          <div className="text-[10px] text-slate-500 font-semibold mb-1">DATA TABLE CELLS (First row serves as Column Headers)</div>
                          {(!block.tableData || block.tableData.length === 0) ? (
                            <Button
                              size="small"
                              type="dashed"
                              icon={<PlusOutlined />}
                              onClick={() => handleBlockChange(idx, "tableData", [["Header 1", "Header 2"], ["Row1 Col1", "Row1 Col2"]])}
                            >
                              Initialize 2x2 Table Grid
                            </Button>
                          ) : (
                            <table className="border-collapse w-full text-xs">
                              <tbody>
                                {block.tableData.map((row, rIdx) => (
                                  <tr key={`r-${rIdx}`}>
                                    {row.map((cell, cIdx) => (
                                      <td key={`c-${cIdx}`} className="p-1 border border-slate-300 dark:border-slate-600 min-w-[120px]">
                                        <Input
                                          value={cell}
                                          onChange={(e) => handleTableChange(idx, rIdx, cIdx, e.target.value)}
                                          size="small"
                                          className={`border-none ${rIdx === 0 ? "font-bold bg-slate-100 dark:bg-slate-700" : ""}`}
                                        />
                                      </td>
                                    ))}
                                    <td className="p-1 border border-transparent">
                                      <Button
                                        size="small"
                                        danger
                                        type="text"
                                        icon={<DeleteOutlined />}
                                        onClick={() => {
                                          const filtered = block.tableData!.filter((_, i) => i !== rIdx);
                                          handleBlockChange(idx, "tableData", filtered);
                                        }}
                                        title="Delete Row"
                                      />
                                    </td>
                                  </tr>
                                ))}
                                <tr>
                                  <td colSpan={block.tableData[0].length} className="pt-2">
                                    <Space>
                                      <Button
                                        size="small"
                                        type="dashed"
                                        onClick={() => {
                                          const cols = block.tableData![0].length;
                                          const newRow = Array(cols).fill("New Cell");
                                          handleBlockChange(idx, "tableData", [...block.tableData!, newRow]);
                                        }}
                                      >
                                        Add Row
                                      </Button>
                                      <Button
                                        size="small"
                                        type="dashed"
                                        onClick={() => {
                                          const newGrid = block.tableData!.map((row) => [...row, "New Col"]);
                                          handleBlockChange(idx, "tableData", newGrid);
                                        }}
                                      >
                                        Add Column
                                      </Button>
                                    </Space>
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </div>
                  </Card>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
};
