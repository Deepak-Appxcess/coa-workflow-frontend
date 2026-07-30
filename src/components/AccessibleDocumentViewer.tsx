"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Space,
  Button,
  Select,
  Input,
  Spin,
  Alert,
  Segmented,
  Tag,
  Tooltip,
  Divider,
} from "antd";
import {
  ZoomInOutlined,
  ZoomOutOutlined,
  BgColorsOutlined,
  TranslationOutlined,
  SearchOutlined,
  PrinterOutlined,
  DownloadOutlined,
  FilePdfOutlined,
  MenuOutlined,
  CloseOutlined,
} from "@ant-design/icons";
import { API_BASE } from "../lib/api";

interface Props {
  attachmentId: string;
  attachmentName: string;
  onClose: () => void;
}

export const AccessibleDocumentViewer: React.FC<Props> = ({
  attachmentId,
  attachmentName,
  onClose,
}) => {
  const [loading, setLoading] = useState(true);
  const [htmlContent, setHtmlContent] = useState("");
  const [docCss, setDocCss] = useState("");
  const [zoom, setZoom] = useState(110); // Default to 110% for baseline readability
  const [theme, setTheme] = useState<"light" | "dark" | "sepia">("light");
  const [widthMode, setWidthMode] = useState<"default" | "narrow" | "wide">("default");
  const [lang, setLang] = useState("Original");
  // "layout" reproduces the original PDF page for page (still live text you can
  // select, copy, search and translate); "reading" is the reflowed transcript,
  // which is easier on a screen reader and on a phone.
  const [viewMode, setViewMode] = useState<"layout" | "reading">("layout");

  const [searchQuery, setSearchQuery] = useState("");
  const [headings, setHeadings] = useState<{ text: string; id: string; tag: string }[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const containerRef = useRef<HTMLDivElement>(null);

  // Load accessible transcript
  const loadTranscript = async () => {
    setLoading(true);
    try {
      const endpoint = viewMode === "layout" ? "layout-view" : "accessible-view";
      const url = `${API_BASE}/api/agenda/public/published/attachments/${attachmentId}/${endpoint}?lang=${lang}`;
      const res = await fetch(url);
      const text = await res.text();

      // Extract only main content if standard document structure is returned
      const match = text.match(/<main[^>]*>([\s\S]*?)<\/main>/i)
                 || text.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      const inner = match ? match[1] : text;
      // The layout view positions text with its own stylesheet; carry it across
      // (its rules are all .ada-* scoped, so nothing leaks into the shell).
      setDocCss(
        Array.from(text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)).map((m) => m[1]).join("\n")
      );
      setHtmlContent(inner);
    } catch (err) {
      setDocCss("");
      setHtmlContent("<p>Failed to load accessible view transcript.</p>");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTranscript();
  }, [attachmentId, lang, viewMode]);

  // The layout view ships an inline script to fit pages to the viewport and to
  // squeeze each run onto its original width. Injected HTML never executes its
  // scripts, so the same two passes run here instead.
  useEffect(() => {
    if (loading || viewMode !== "layout" || !containerRef.current) return;
    const root = containerRef.current;

    const fit = () => {
      root.querySelectorAll<HTMLElement>(".ada-doc").forEach((doc) => {
        const page = doc.querySelector<HTMLElement>(".ada-pg");
        if (!page) return;
        const pageWidth = parseFloat(page.style.width) || page.offsetWidth;
        const scale = Math.min(1, (root.clientWidth - 24) / pageWidth);
        doc.style.transformOrigin = "0 0";
        doc.style.transform = scale < 1 ? `scale(${scale})` : "";
        doc.style.height = scale < 1 ? `${doc.scrollHeight * scale}px` : "";

        // Measure every run before writing any transform, so the two phases
        // don't thrash layout on documents with thousands of runs.
        const runs = Array.from(doc.querySelectorAll<HTMLElement>(".ada-l[data-w]"));
        runs.forEach((el) => { el.style.transform = ""; });
        const ratios = runs.map((el) => {
          const want = parseFloat(el.dataset.w || "0");
          const have = el.getBoundingClientRect().width / (scale || 1);
          return want > 0 && have > 0 ? want / have : 1;
        });
        runs.forEach((el, i) => {
          if (Math.abs(ratios[i] - 1) > 0.02) el.style.transform = `scaleX(${ratios[i].toFixed(4)})`;
        });
      });
    };

    const id = window.setTimeout(fit, 60);
    if (document.fonts?.ready) document.fonts.ready.then(fit).catch(() => {});
    let timer = 0;
    const onResize = () => { window.clearTimeout(timer); timer = window.setTimeout(fit, 120); };
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, [htmlContent, loading, viewMode, zoom, widthMode]);

  // Extract headings from DOM for navigation once transcript is rendered
  useEffect(() => {
    if (loading || !containerRef.current) return;

    // Wait a tick for DOM to register
    setTimeout(() => {
      if (!containerRef.current) return;
      const headingEls = containerRef.current.querySelectorAll("h1, h2, h3, h4");
      const list = Array.from(headingEls).map((el, idx) => {
        const id = el.id || `heading-${idx}`;
        el.id = id;
        // Make headings focusable for AT key navigation
        el.setAttribute("tabindex", "-1");
        return {
          text: el.textContent || "Untitled Heading",
          id: id,
          tag: el.tagName.toLowerCase(),
        };
      });
      setHeadings(list);
    }, 100);
  }, [htmlContent, loading]);

  const handleZoom = (direction: "in" | "out") => {
    setZoom((prev) => {
      if (direction === "in") return Math.min(prev + 15, 250);
      return Math.max(prev - 15, 90);
    });
  };

  const handlePrint = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    
    // Combine stylesheet rules
    const rules = `
      body { font-family: sans-serif; line-height: 1.6; padding: 2rem; color: #111; background: #fff; }
      h1, h2, h3, h4 { color: #1e3a8a; }
      table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
      th, td { border: 1px solid #aaa; padding: 8px; text-align: left; }
      th { background-color: #eee; }
      .ada-img-placeholder { border: 1px dashed #666; padding: 1rem; text-align: center; }
      .ada-artifact { display: none; }
    `;

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${attachmentName}</title>
          <style>${rules}</style>
        </head>
        <body>
          <h1>${attachmentName}</h1>
          <hr />
          ${containerRef.current?.innerHTML || htmlContent}
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 300);
  };

  const handleSearch = (val: string) => {
    setSearchQuery(val);
    if (!containerRef.current) return;
    
    // Remove previous highlights
    const prevHighlights = containerRef.current.querySelectorAll("mark.ada-search-highlight");
    prevHighlights.forEach((mark) => {
      const parent = mark.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(mark.textContent || ""), mark);
        parent.normalize();
      }
    });

    if (!val.trim()) return;

    // Highlight text contents securely
    const reg = new RegExp(`(${val.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&")})`, "gi");
    
    const highlightTextNodes = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || "";
        if (reg.test(text)) {
          const span = document.createElement("span");
          span.innerHTML = text.replace(reg, '<mark class="ada-search-highlight" style="background: yellow; color: black; font-weight: bold;">$1</mark>');
          node.parentNode?.replaceChild(span, node);
        }
      } else {
        // Recurse children
        const children = Array.from(node.childNodes);
        children.forEach(highlightTextNodes);
      }
    };

    highlightTextNodes(containerRef.current);
  };

  // Resolve layout width CSS
  const getWidthClass = () => {
    if (widthMode === "narrow") return "max-w-xl";
    if (widthMode === "wide") return "max-w-5xl";
    return "max-w-3xl";
  };

  // Theme styling mapping
  const getThemeClass = () => {
    if (theme === "dark") return "bg-slate-950 text-slate-100";
    if (theme === "sepia") return "bg-[#f4ecd8] text-[#5b4636]";
    return "bg-white text-slate-900";
  };

  return (
    <div className={`fixed inset-0 z-50 flex flex-col font-sans overflow-hidden ${getThemeClass()}`}>
      {/* ACCESS TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 gap-3 shadow-sm shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Button
            type="text"
            icon={sidebarOpen ? <CloseOutlined /> : <MenuOutlined />}
            onClick={() => setSidebarOpen(!sidebarOpen)}
            title="Toggle Landmarks Outline"
            aria-label="Toggle Landmarks Outline"
          />
          <h1 className="font-extrabold text-sm sm:text-base truncate m-0">{attachmentName}</h1>
          <Tag className="m-0 uppercase text-[9px] font-bold tracking-widest bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400 border-indigo-200">
            ADA HTML Transcript
          </Tag>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Original page layout vs reflowed reading order */}
          <Segmented
            size="small"
            value={viewMode}
            onChange={(v) => setViewMode(v as "layout" | "reading")}
            options={[
              { label: "Original layout", value: "layout" },
              { label: "Reading view", value: "reading" },
            ]}
          />

          {/* Zoom Controls */}
          <Space.Compact size="small">
            <Tooltip title="Zoom Out Text">
              <Button icon={<ZoomOutOutlined />} onClick={() => handleZoom("out")} disabled={zoom <= 90} />
            </Tooltip>
            <Button size="small" disabled className="font-bold text-[11px] min-w-14">
              {zoom}%
            </Button>
            <Tooltip title="Zoom In Text">
              <Button icon={<ZoomInOutlined />} onClick={() => handleZoom("in")} disabled={zoom >= 250} />
            </Tooltip>
          </Space.Compact>

          {/* Theme Selector */}
          <Select
            value={theme}
            onChange={setTheme}
            size="small"
            style={{ width: 96 }}
            suffixIcon={<BgColorsOutlined />}
          >
            <Select.Option value="light">Light</Select.Option>
            <Select.Option value="dark">Dark</Select.Option>
            <Select.Option value="sepia">Sepia</Select.Option>
          </Select>

          {/* Width Selector */}
          <Select
            value={widthMode}
            onChange={setWidthMode}
            size="small"
            style={{ width: 104 }}
          >
            <Select.Option value="default">Default Width</Select.Option>
            <Select.Option value="narrow">Narrow Focus</Select.Option>
            <Select.Option value="wide">Wide Layout</Select.Option>
          </Select>

          {/* Language translation */}
          <Select
            value={lang}
            onChange={setLang}
            size="small"
            style={{ width: 110 }}
            suffixIcon={<TranslationOutlined />}
          >
            <Select.Option value="Original">Original (EN)</Select.Option>
            <Select.Option value="ES">Español (ES)</Select.Option>
            <Select.Option value="FR">Français (FR)</Select.Option>
            <Select.Option value="ZH">中文 (ZH)</Select.Option>
          </Select>

          {/* Print/Download Actions */}
          <Space>
            <Tooltip title="Print Transcript">
              <Button size="small" icon={<PrinterOutlined />} onClick={handlePrint} />
            </Tooltip>
            {/* The file as uploaded, and the accessible build of the same pages. */}
            <Tooltip title="Open the PDF exactly as it was uploaded">
              <Button
                size="small"
                icon={<FilePdfOutlined />}
                href={`${API_BASE}/api/agenda/public/published/attachments/${attachmentId}/original-pdf`}
                target="_blank"
              >
                Original PDF
              </Button>
            </Tooltip>
            <Tooltip title="Same pages as the original, with selectable and copyable text">
              <Button
                size="small"
                type="primary"
                ghost
                icon={<DownloadOutlined />}
                href={`${API_BASE}/api/agenda/public/published/attachments/${attachmentId}/accessible-pdf`}
                target="_blank"
              >
                ADA PDF
              </Button>
            </Tooltip>
            <Button size="small" type="primary" danger onClick={onClose} icon={<CloseOutlined />} />
          </Space>
        </div>
      </div>

      {/* SEARCH PANEL */}
      <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-850 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/40 shrink-0">
        <div className="w-full max-w-md flex items-center">
          <Input
            placeholder="Search transcript text..."
            prefix={<SearchOutlined className="text-slate-400" />}
            allowClear
            value={searchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            className="rounded-lg text-xs"
          />
        </div>
        <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
          WCAG 2.1 AA Conformant view
        </div>
      </div>

      {/* MAIN CONTAINER */}
      <div className="flex-1 flex overflow-hidden">
        {/* SIDEBAR: Headings List */}
        {sidebarOpen && (
          <aside className="w-64 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 overflow-y-auto p-4 shrink-0 transition-all duration-300">
            <h2 className="text-xs font-extrabold text-slate-400 tracking-wider uppercase mb-3">Landmarks Navigation</h2>
            {headings.length === 0 ? (
              <span className="text-xs text-slate-400">No outline headings found.</span>
            ) : (
              <nav className="space-y-1" aria-label="Headings Outline">
                {headings.map((head) => (
                  <button
                    key={head.id}
                    onClick={() => {
                      const el = document.getElementById(head.id);
                      if (el) {
                        el.scrollIntoView({ behavior: "smooth" });
                        el.focus();
                      }
                    }}
                    className={`block w-full text-left text-xs text-indigo-600 dark:text-indigo-400 hover:underline py-1 truncate ${
                      head.tag === "h1"
                        ? "font-bold pl-0"
                        : head.tag === "h2"
                        ? "font-semibold pl-2"
                        : head.tag === "h3"
                        ? "pl-4 text-slate-600 dark:text-slate-400"
                        : "pl-6 text-slate-500 dark:text-slate-500"
                    }`}
                  >
                    {head.text}
                  </button>
                ))}
              </nav>
            )}
          </aside>
        )}

        {/* TRANSCRIPT PANEL */}
        <div className="flex-1 overflow-y-auto p-6 md:p-8 flex justify-center focus:outline-none" id="ada-reader-body" tabIndex={-1}>
          {loading ? (
            <div className="flex flex-col items-center justify-center self-center py-20">
              <Spin size="large" />
              <span className="text-xs text-slate-400 mt-4">Compiling accessible HTML transcript...</span>
            </div>
          ) : (
            <>
            {/* Stylesheet that came with the document (all .ada-* scoped). */}
            {docCss && <style dangerouslySetInnerHTML={{ __html: docCss }} />}
            <article
              ref={containerRef}
              className={
                viewMode === "layout"
                  ? "w-full focus:outline-none"
                  : `w-full ${getWidthClass()} prose prose-slate dark:prose-invert leading-relaxed focus:outline-none`
              }
              // In layout mode the type sizes come from the source document, so
              // the reader's zoom must not fight them.
              style={viewMode === "layout" ? undefined : { fontSize: `${zoom}%` }}
              aria-label={
                viewMode === "layout"
                  ? "Document in its original page layout"
                  : "Accessible document text transcript"
              }
              dangerouslySetInnerHTML={{ __html: htmlContent }}
            />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
