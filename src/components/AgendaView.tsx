"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card, Button, Space, Tag, Row, Col, Form, Input, Select, DatePicker, Divider, Timeline, Popconfirm, Spin, Empty, App, Segmented, Upload, Modal, Switch, Popover, Drawer, Tooltip } from 'antd';
import type { UploadProps } from 'antd';
import {
  PlusOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  CalendarOutlined,
  LeftOutlined,
  RightOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ExclamationCircleOutlined,
  SendOutlined,
  EditOutlined,
  ArrowLeftOutlined,
  DeleteOutlined,
  UsergroupAddOutlined,
  CloudUploadOutlined,
  PrinterOutlined,
  FilePdfOutlined,
  Html5Outlined,
  YoutubeOutlined,
  InboxOutlined,
  CloseOutlined,
  UserOutlined,
  PaperClipOutlined,
  MessageOutlined,
  SearchOutlined,
  LinkOutlined,
  EyeOutlined,
  FileTextOutlined,
  BranchesOutlined,
  HistoryOutlined,
  CommentOutlined,
  SolutionOutlined,
  TeamOutlined
} from '@ant-design/icons';
import { ResponsiveTable, CardField } from './ResponsiveTable';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { can } from '../lib/rbac';
import { AgendaItem, WorkflowStage } from '../data/mockData';
import { agendaApi, translateApi, filesApi, uploadToS3, downloadAuthedFile } from '../lib/services';
import { ApiError, API_BASE, tokenStore } from '../lib/api';
import { MediaManager } from './MediaManager';
import { ScheduleManager } from './ScheduleManager';
import { buildAgendaDocument, printAgendaDocument, parseTemplateSections } from '../lib/agendaDocument';
import { canActOnCurrentStage } from '../lib/stageAuth';
import { agendaBucketOf, bucketHint } from '../lib/agendaBuckets';

// --------------------------------------------------------------------------- //
// Continuous-document viewer persistence
//
// Building the continuous document (agenda body + every attachment, OCR'd) is
// expensive, and the review board remounts on every navigation. These two caches
// live outside the component so leaving the board and coming back restores the
// same document, the same rendering, and the same place in it — instead of a
// spinner and a jump to page one.
// --------------------------------------------------------------------------- //

/** Built HTML per `${agendaId}:${exact|reflow}`. Session-lifetime, in memory. */
const CONTINUOUS_CACHE = new Map<string, string>();

interface ViewerState {
  previewMode?: 'document' | 'merged';
  adaReading?: boolean;
  search?: string;
  /** Scroll offset per `${previewMode}:${exact|reflow}`. */
  scroll?: Record<string, number>;
}

// sessionStorage rather than memory: a full page reload should also land you back
// where you were, and the payload is a handful of numbers per agenda.
const VIEWER_STATE_KEY = 'agendaflow:viewer';

const readAllViewerState = (): Record<string, ViewerState> => {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.sessionStorage.getItem(VIEWER_STATE_KEY) || '{}');
  } catch {
    return {};
  }
};

const readViewerState = (agendaId: string): ViewerState | undefined =>
  readAllViewerState()[agendaId];

const writeViewerState = (agendaId: string, state: ViewerState): void => {
  if (typeof window === 'undefined') return;
  try {
    const all = readAllViewerState();
    all[agendaId] = { ...all[agendaId], ...state };
    window.sessionStorage.setItem(VIEWER_STATE_KEY, JSON.stringify(all));
  } catch {
    // Private mode or quota — the viewer still works, it just won't remember.
  }
};

export const AgendaView: React.FC = () => {
  const {
    agendaItems,
    departments,
    templates,
    workflows,
    selectedAgendaIdForReview,
    setSelectedAgendaIdForReview,
    loadAgendaDetail,
    refreshData,
  } = useApp();
  const { user, permissions } = useAuth();
  const isAdmin = user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin' || user?.role === 'Department Admin';
  const isCityClerk = user?.role === 'City Clerk';
  const isCreator = user?.role === 'Creator';
  const isViewer = user?.role === 'Viewer';
  // Capability gates. Role name comparisons scattered through this file meant a
  // City Clerk or Council Admin with every right to submit still saw no submit
  // card, while "publish" was pinned to `isAdmin` regardless of configuration.
  const mayCreate = can(permissions, 'agenda.create');
  const mayPublish = can(permissions, 'agenda.publish');
  const mayEditAny = can(permissions, 'agenda.edit_any');
  const mayEditOwn = can(permissions, 'agenda.edit_own');
  const mayDeleteAny = can(permissions, 'agenda.delete_any');
  const mayDeleteOwnDraft = can(permissions, 'agenda.delete_own_draft');
  const maySubmit = can(permissions, 'agenda.submit');
  const todayStr = new Date().toISOString().slice(0, 10);
  const { message, modal } = App.useApp();

  // Whether this user may start a new agenda — driven by workflow configuration,
  // not by role alone. At least one visible workflow must be initiable by them:
  //  - the workflow's department scope must include their department (or be org-wide);
  //  - the first stage's assigned roles say who may initiate (e.g. Creator);
  //    a Department Admin of an in-scope department always qualifies;
  //  - a workflow with no roles specified is open to anyone in scope.
  // Org admins and the City Clerk are exempt from the check.
  const canCreateAgenda = useMemo(() => {
    // No create capability at all (Reviewer, Approver, Viewer) → never.
    if (!mayCreate) return false;
    if (user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin') return true;
    if (user?.role === 'City Clerk') return true; // clerks file agenda requests
    const userDept = String(user?.department_id ?? '');
    return workflows.some(w => {
      const scope = w.departmentIds?.length
        ? w.departmentIds
        : w.departmentId ? [w.departmentId] : [];
      if (scope.length && !scope.includes(userDept)) return false;
      if (user?.role === 'Department Admin') return true; // admin of an in-scope department
      const roles = w.stages[0]?.assignedRoles || [];
      if (!roles.length) return true; // unrestricted workflow — anyone in scope
      return roles.includes(user?.role || '');
    });
  }, [workflows, user, mayCreate]);

  const [viewMode, setViewMode] = useState<'board' | 'list' | 'calendar' | 'create'>('board');
  // Month shown in the calendar view.
  const [agendaCalMonth, setAgendaCalMonth] = useState<{ y: number; m: number }>(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  // Day whose full list is open in the calendar's side panel (YYYY-MM-DD).
  const [calDayOpen, setCalDayOpen] = useState<string | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [newCommentsText, setNewCommentsText] = useState('');
  const [recordingUrl, setRecordingUrl] = useState('');
  const [sendBackTarget, setSendBackTarget] = useState<string>('');
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [editContentOpen, setEditContentOpen] = useState(false);
  const [editSections, setEditSections] = useState<{ title: string; body: string }[]>([]);
  const [editSectioned, setEditSectioned] = useState(true);
  const [reviewerIds, setReviewerIds] = useState<string[]>([]);
  const [submitWorkflowId, setSubmitWorkflowId] = useState<string | undefined>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [contentLang, setContentLang] = useState<'Original' | 'EN' | 'ES' | 'FR' | 'ZH'>('Original');
  const [translatedContent, setTranslatedContent] = useState<Record<string, string>>({});
  const [translatingContent, setTranslatingContent] = useState(false);

  // Files uploaded to S3 in the create form, attached to the agenda right after
  // it is created (attachments need the new agenda's id, which doesn't exist yet).
  type PendingFile = { name: string; file_key: string; content_type?: string; size_bytes?: number; kind: string };
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [uploadingCreate, setUploadingCreate] = useState(false);

  const [createForm] = Form.useForm();

  // Load full detail (content/comments/history) when an item is opened.
  useEffect(() => {
    if (!selectedAgendaIdForReview) return;
    setDetailLoading(true);
    setNewCommentsText('');
    setReviewerIds([]);
    loadAgendaDetail(selectedAgendaIdForReview).finally(() => setDetailLoading(false));
  }, [selectedAgendaIdForReview, loadAgendaDetail]);

  const currentReviewItem = agendaItems.find(i => i.id === selectedAgendaIdForReview);
  const selectedTemplate = templates.find(t => t.id === selectedTemplateId);
  // Sections of a section-built template (so the creator can see/fill them all).
  const templateSections = useMemo(
    () => parseTemplateSections(selectedTemplate?.html_layout),
    [selectedTemplate]
  );
  const editableSections = useMemo(
    () => (templateSections || []).filter(s => s.kind !== 'header'),
    [templateSections]
  );
  const sectionToText = (html: string): string =>
    (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/[ \t]+\n/g, '\n').trim();

  // On reject, the reviewer can choose the stage the agenda goes back to.
  // value '' = back to the creator/draft (no stage change); otherwise a stage id.
  // Prefill the recording link from the loaded agenda.
  useEffect(() => { setRecordingUrl(currentReviewItem?.recordingUrl || ''); }, [currentReviewItem?.id, currentReviewItem?.recordingUrl]);

  const rejectTargets = useMemo(() => {
    const wf = workflows.find(w => String(w.id) === String(currentReviewItem?.workflowId));
    const opts: { value: string; label: string }[] = [{ value: '', label: 'Creator — back to Draft' }];
    (wf?.stages || []).forEach(s => {
      if (s.name && s.name !== currentReviewItem?.currentStage) opts.push({ value: String(s.id), label: s.name });
    });
    return opts;
  }, [workflows, currentReviewItem]);

  // Whether the agenda is currently sitting at the LAST stage before publish. The
  // recorded-meeting (YouTube) link is offered here so it can be pasted during the
  // final review — not only on the "Ready to Publish" screen.
  const isAtPrePublishStage = useMemo(() => {
    const wf = workflows.find(w => String(w.id) === String(currentReviewItem?.workflowId));
    if (!wf || !currentReviewItem?.currentStage) return false;
    // wf.stages is already ordered by the adapter.
    if (wf.stages.length < 2) return false;
    // The final stage is the publish/terminal stage; the one before it is pre-publish.
    const prePublish = wf.stages[wf.stages.length - 2];
    return prePublish?.name === currentReviewItem.currentStage;
  }, [workflows, currentReviewItem]);

  // The stage immediately before the current one — the natural "send back to" default.
  const previousStage = useMemo(() => {
    const wf = workflows.find(w => String(w.id) === String(currentReviewItem?.workflowId));
    if (!wf || !currentReviewItem?.currentStage) return null;
    const idx = wf.stages.findIndex(s => s.name === currentReviewItem.currentStage);
    return idx > 0 ? wf.stages[idx - 1] : null;
  }, [workflows, currentReviewItem]);

  const itemTemplate = useMemo(() => {
    if (!currentReviewItem) return null;
    return templates.find(t => t.name === currentReviewItem.templateName || t.id === currentReviewItem.templateId);
  }, [currentReviewItem, templates]);

  // Full readable document (logo header + template layout or default + content +
  // attachments) — the whole agenda A–Z, not just the content block.
  const renderedContent = useMemo(() => {
    if (!currentReviewItem) return '';
    try {
      return buildAgendaDocument(currentReviewItem, itemTemplate?.html_layout);
    } catch (e) {
      console.error('Failed building agenda document', e);
      return currentReviewItem.content;
    }
  }, [currentReviewItem, itemTemplate]);

  // Reset the language toggle whenever a different item is opened.
  useEffect(() => {
    setContentLang('Original');
    setTranslatedContent({});
  }, [currentReviewItem?.id]);

  // Translate the rendered content on demand (cached per language, non-destructive).
  useEffect(() => {
    if (contentLang === 'Original' || !renderedContent) return;
    if (translatedContent[contentLang] !== undefined) return;
    let active = true;
    (async () => {
      setTranslatingContent(true);
      try {
        const { translated } = await translateApi.translate(renderedContent, contentLang);
        if (active) setTranslatedContent(prev => ({ ...prev, [contentLang]: translated }));
      } catch (err) {
        if (active) {
          message.error(err instanceof ApiError ? err.message : 'Translation failed');
          setContentLang('Original');
        }
      } finally {
        if (active) setTranslatingContent(false);
      }
    })();
    return () => { active = false; };
  }, [contentLang, renderedContent, translatedContent, message]);

  const displayContent = contentLang === 'Original'
    ? renderedContent
    : (translatedContent[contentLang] ?? renderedContent);

  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Whether the agenda has at least one PDF attachment that can be appended.
  const hasPdfAttachment = useMemo(
    () => (currentReviewItem?.attachments || []).some(
      a => a.kind === 'PDF' || a.type === 'PDF' || /\.pdf$/i.test(a.name || '')
    ),
    [currentReviewItem]
  );

  // Preview mode: the editable HTML document, or the whole continuous document
  // rendered as accessible, selectable HTML (agenda body + attachments).
  const [previewMode, setPreviewMode] = useState<'document' | 'merged'>('document');
  // Continuous view: false = exact PDF-like layout (selectable, OCR fills in scanned
  // pages); true = reformatted ADA reading view. Toggled near "Agenda Content".
  const [adaReading, setAdaReading] = useState(false);
  const [mergedAdaHtml, setMergedAdaHtml] = useState<string | null>(null);
  const [loadingMerged, setLoadingMerged] = useState(false);
  // Live "find in the preview" query — highlights matches inside the preview
  // iframe only (not the surrounding app chrome).
  const [previewSearch, setPreviewSearch] = useState('');
  const previewIframeRef = useRef<HTMLIFrameElement>(null);

  // Restore the viewer exactly as it was left for this agenda — which tab, which
  // rendering, and where in the document. Leaving the review board and coming back
  // used to drop you at the top of a freshly rebuilt "Document" view, which on a
  // long packet meant hunting for your place again.
  useEffect(() => {
    const id = currentReviewItem?.id;
    if (!id) return;
    const saved = readViewerState(id);
    setPreviewMode(saved?.previewMode ?? 'document');
    setAdaReading(saved?.adaReading ?? false);
    setPreviewSearch(saved?.search ?? '');
  }, [currentReviewItem?.id]);

  // Persist the choice as it changes, so the restore above has something to read.
  useEffect(() => {
    const id = currentReviewItem?.id;
    if (!id) return;
    writeViewerState(id, { previewMode, adaReading, search: previewSearch });
  }, [currentReviewItem?.id, previewMode, adaReading, previewSearch]);

  // The moment an item opens, warm its accessible view in the background so the
  // ADA preview (inline or in a new tab) is ready with no wait when clicked.
  useEffect(() => {
    if (!currentReviewItem) return;
    agendaApi.exactHtmlWarm(Number(currentReviewItem.id)).catch(() => { /* best-effort */ });
  }, [currentReviewItem?.id]);

  // When Continuous PDF is selected, load the whole merged document into the frame
  // as selectable HTML: the exact PDF-like layout by default, or the reformatted
  // ADA reading view when toggled. Both keep text selectable.
  //
  // Keyed on the agenda *id*, not the item object: `currentReviewItem` is rebuilt
  // by every refreshData()/loadAgendaDetail(), so depending on the object made this
  // effect re-run after any comment or decision — blanking the frame and rebuilding
  // a document that had not changed.
  const reviewItemId = currentReviewItem?.id;
  useEffect(() => {
    if (previewMode !== 'merged' || !reviewItemId) return;
    let active = true;
    const id = Number(reviewItemId);
    const variant = adaReading ? 'reflow' : 'exact';
    const cacheKey = `${id}:${variant}`;

    // Already built this document in this session — show it immediately.
    const cached = CONTINUOUS_CACHE.get(cacheKey);
    if (cached) {
      setMergedAdaHtml(cached);
      setLoadingMerged(false);
      return;
    }

    setLoadingMerged(true);
    setMergedAdaHtml(null);
    const path = agendaApi.exactHtmlPath(id, false, variant);
    const load = async (): Promise<{ pending: boolean; html: string }> => {
      const res = await fetch(`${API_BASE}${path}`, {
        headers: tokenStore.access ? { Authorization: `Bearer ${tokenStore.access}` } : {},
      });
      if (!res.ok) {
        let detail = `Could not build the accessible view (HTTP ${res.status})`;
        try { detail = (await res.json()).detail || detail; } catch { /* not JSON */ }
        throw new ApiError(res.status, detail);
      }
      return { pending: res.headers.get('X-OCR-Pending') === 'true', html: await res.text() };
    };
    (async () => {
      try {
        const first = await load();
        if (!active) return;
        // Only cache a fully-recognised build; a pending one would pin the
        // "still OCRing" version for the rest of the session.
        if (!first.pending) CONTINUOUS_CACHE.set(cacheKey, first.html);
        setMergedAdaHtml(first.html);
        setLoadingMerged(false);
        // Scanned attachment pages finish OCR in the background — swap in the
        // fully-recognised version once it's ready.
        let tries = 0;
        while (active && first.pending && tries < 20) {
          tries++;
          await new Promise((r) => setTimeout(r, 8000));
          if (!active) return;
          try {
            if (!(await agendaApi.exactHtmlStatus(id)).pending) {
              const full = await load();
              CONTINUOUS_CACHE.set(cacheKey, full.html);
              if (active) setMergedAdaHtml(full.html);
              break;
            }
          } catch { /* keep polling */ }
        }
      } catch (err) {
        if (active) {
          message.error(err instanceof ApiError ? err.message : 'Could not build the accessible view');
          setLoadingMerged(false);
          setPreviewMode('document');
        }
      }
    })();
    return () => { active = false; };
  }, [previewMode, adaReading, reviewItemId, message]);

  // Remember where the reader was in the frame, and put them back there once the
  // same document renders again. Both preview frames are same-origin srcDoc, so
  // their scroll position is directly readable.
  const restoreScroll = useCallback(() => {
    const id = reviewItemId;
    const win = previewIframeRef.current?.contentWindow;
    if (!id || !win) return;
    const key = `${previewMode}:${adaReading ? 'reflow' : 'exact'}`;
    const y = readViewerState(id)?.scroll?.[key];
    if (!y) return;
    // Two passes: images and fitted pages settle after first paint.
    win.scrollTo(0, y);
    window.setTimeout(() => { try { win.scrollTo(0, y); } catch { /* frame gone */ } }, 250);
  }, [reviewItemId, previewMode, adaReading]);

  useEffect(() => {
    const id = reviewItemId;
    const win = previewIframeRef.current?.contentWindow;
    if (!id || !win) return;
    const key = `${previewMode}:${adaReading ? 'reflow' : 'exact'}`;
    let timer = 0;
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const prev = readViewerState(id);
        writeViewerState(id, { ...prev, scroll: { ...(prev?.scroll || {}), [key]: win.scrollY } });
      }, 200);
    };
    win.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      try { win.removeEventListener('scroll', onScroll); } catch { /* frame gone */ }
    };
  }, [reviewItemId, previewMode, adaReading, mergedAdaHtml, displayContent]);

  // Highlight `previewSearch` inside the preview iframe (both Document and
  // Continuous views are same-origin srcDoc frames), using the CSS Custom
  // Highlight API so nothing in the surrounding page is touched.
  const highlightPreview = useCallback((query: string) => {
    const iframe = previewIframeRef.current;
    if (!iframe) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const win = iframe.contentWindow as any;
    const doc = iframe.contentDocument;
    if (!win || !doc || !doc.body || !win.CSS || !win.CSS.highlights || !win.Highlight) return;
    win.CSS.highlights.delete('agenda-search');
    const q = (query || '').trim().toLowerCase();
    if (q.length < 2) return;
    if (!doc.getElementById('__agenda_hl')) {
      const st = doc.createElement('style');
      st.id = '__agenda_hl';
      st.textContent = '::highlight(agenda-search){ background:#fde047; color:#111; }';
      (doc.head || doc.body).appendChild(st);
    }
    const ranges: Range[] = [];
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = (node.nodeValue || '').toLowerCase();
      let i = text.indexOf(q);
      while (i !== -1) {
        try {
          const r: Range = new win.Range();
          r.setStart(node, i);
          r.setEnd(node, i + q.length);
          ranges.push(r);
        } catch { /* skip */ }
        i = text.indexOf(q, i + q.length);
      }
    }
    if (ranges.length) {
      win.CSS.highlights.set('agenda-search', new win.Highlight(...ranges));
      try { (ranges[0].startContainer.parentElement as HTMLElement | null)?.scrollIntoView({ block: 'center' }); } catch { /* ignore */ }
    }
  }, []);

  // Re-highlight when the query changes (the iframe's own onLoad handles re-highlight
  // after content swaps).
  useEffect(() => { highlightPreview(previewSearch); }, [previewSearch, highlightPreview]);

  // Download the server-rendered PDF (optionally with attachment pages appended
  // continuously after the agenda body), saving it as a file.
  const downloadServerPdf = async (withAttachments: boolean) => {
    if (!currentReviewItem) return;
    setDownloadingPdf(true);
    try {
      const blob = await agendaApi.pdfBlob(Number(currentReviewItem.id), withAttachments);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(currentReviewItem.title || 'agenda').replace(/[^\w.-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to generate PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  // ADA: the exact-layout accessible HTML of the item's uploaded PDF
  // attachment(s), rendered server-side from the S3 file — each page reproduced
  // at its original coordinates as real, selectable text.
  const downloadHtml = async () => {
    const id = currentReviewItem?.id;
    if (!id) { message.info('Open an agenda item first'); return; }
    const filename = `${(currentReviewItem?.title || 'agenda').replace(/[^\w.-]+/g, '_')}_exact_layout.html`;
    try {
      await downloadAuthedFile(agendaApi.exactHtmlPath(Number(id), true), filename);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Could not download the accessible HTML');
    }
  };
  // Open the exact-layout accessible HTML in a new tab. The tab is opened
  // synchronously on click (before any await) so the browser keeps the click's
  // user-activation and doesn't block it as a pop-up. Scanned-page OCR runs in
  // the background: the first response may be "pending", so we poll and swap in
  // the fully-selectable version once the X-OCR-Pending header flips to false.
  const previewAccessibleHtml = async () => {
    const id = currentReviewItem?.id;
    if (!id) { message.info('Open an agenda item first'); return; }
    const win = window.open('', '_blank');
    if (!win) { message.warning('Please allow pop-ups to preview the accessible document.'); return; }
    win.document.write('<p style="font:14px sans-serif;padding:16px;color:#555">Loading accessible preview…</p>');

    const path = agendaApi.exactHtmlPath(Number(id));
    const loadFull = async (): Promise<{ pending: boolean; url: string }> => {
      const res = await fetch(`${API_BASE}${path}`, {
        headers: tokenStore.access ? { Authorization: `Bearer ${tokenStore.access}` } : {},
      });
      if (!res.ok) {
        let detail = 'Could not open the accessible view';
        try { detail = (await res.json()).detail || detail; } catch { /* ignore */ }
        throw new ApiError(res.status, detail);
      }
      const pending = res.headers.get('X-OCR-Pending') === 'true';
      return { pending, url: URL.createObjectURL(await res.blob()) };
    };

    try {
      const first = await loadFull();
      if (win.closed) { URL.revokeObjectURL(first.url); return; }
      win.location.href = first.url;                 // show it (partial while OCR runs)
      if (!first.pending) return;
      // Poll the CHEAP status endpoint (no re-render); swap in the fully
      // selectable version once scanned-page OCR has finished.
      while (!win.closed) {
        await new Promise((r) => setTimeout(r, 15000));
        if (win.closed) return;
        let done = false;
        try { done = !(await agendaApi.exactHtmlStatus(Number(id))).pending; } catch { continue; }
        if (!done) continue;
        const full = await loadFull();
        if (win.closed) { URL.revokeObjectURL(full.url); return; }
        win.location.href = full.url;                // ready — selectable everywhere
        return;
      }
    } catch (err) {
      if (!win.closed) win.close();
      message.error(err instanceof ApiError ? err.message : 'Could not open the accessible view');
    }
  };
  const openHtml = async () => {
    if (!currentReviewItem) return;
    // Open the agenda as a real, shareable link: render the PDF, store it in S3,
    // and open the presigned URL (a proper hyperlink, not a transient blob).
    const hide = message.loading('Preparing document link…', 0);
    try {
      const { url } = await agendaApi.pdfLink(Number(currentReviewItem.id), false);
      hide();
      const w = window.open(url, '_blank', 'noopener');
      if (!w) { message.warning('Please allow pop-ups to open the document.'); }
    } catch (err) {
      hide();
      message.error(err instanceof ApiError ? err.message : 'Could not generate the document link');
    }
  };

  // All members across departments, used for tagging reviewers.
  const memberOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: { value: string; label: string }[] = [];
    departments.forEach(d =>
      d.members.forEach(m => {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          out.push({ value: m.id, label: `${m.name} · ${m.role} (${d.code})` });
        }
      })
    );
    return out;
  }, [departments]);

  // Members eligible to review a given stage — mirrors the backend's per-stage
  // authorization: assigned roles OR assigned departments/members. Returns null
  // for an unrestricted stage (no assignments), where anyone may be tagged.
  const stageReviewerOptions = useCallback((stage: WorkflowStage | undefined) => {
    if (!stage) return null;
    const roles = stage.assignedRoles || [];
    const stageDepts = stage.assignedDepartments || [];
    if (!roles.length && !stageDepts.length) return null; // unrestricted stage

    const seen = new Set<string>();
    const out: { value: string; label: string }[] = [];
    const add = (id: string, label: string) => {
      if (!seen.has(id)) { seen.add(id); out.push({ value: id, label }); }
    };

    // Role-based eligibility (any member holding an assigned role).
    if (roles.length) {
      departments.forEach(d =>
        d.members.forEach(m => {
          if (roles.includes(m.role)) add(m.id, `${m.name} · ${m.role} (${d.code})`);
        })
      );
    }

    // Department / member-based eligibility.
    stageDepts.forEach(sd => {
      const dept = departments.find(d => String(d.id) === String(sd.departmentId));
      if (sd.memberIds.length) {
        // Specific members of the department.
        sd.memberIds.forEach(mid => {
          const m = dept?.members.find(mm => String(mm.id) === String(mid))
            || departments.flatMap(dd => dd.members).find(mm => String(mm.id) === String(mid));
          if (m) add(m.id, `${m.name} · ${m.role}${dept ? ` (${dept.code})` : ''}`);
          else {
            // Fall back to the names resolved by the API on the stage itself.
            const resolved = sd.members?.find(x => String(x.id) === String(mid));
            if (resolved) add(String(resolved.id), resolved.name);
          }
        });
      } else if (dept) {
        // Whole department is authorized.
        dept.members.forEach(m => add(m.id, `${m.name} · ${m.role} (${dept.code})`));
      }
    });
    return out;
  }, [departments]);

  // The stage a submission will enter: a rejected item resumes at the stage it
  // was sent back to; otherwise the first stage that requires approval.
  const submitTargetStage = useMemo(() => {
    if (!submitWorkflowId) return undefined;
    const wf = workflows.find(w => String(w.id) === String(submitWorkflowId));
    if (!wf) return undefined;
    const resume = currentReviewItem?.status === 'Rejected' && currentReviewItem.currentStage
      ? wf.stages.find(s => s.name === currentReviewItem.currentStage)
      : undefined;
    return resume || wf.stages.find(s => s.approvalRule !== 'No approval required');
  }, [submitWorkflowId, workflows, currentReviewItem]);

  // Reviewer choices for the submit card (null -> unrestricted, show everyone).
  const submitReviewerOptions = useMemo(
    () => stageReviewerOptions(submitTargetStage),
    [stageReviewerOptions, submitTargetStage]
  );

  // Reviewer choices for the under-review decision panel (current stage).
  const reviewPanelReviewerOptions = useMemo(() => {
    if (!currentReviewItem?.workflowId) return null;
    const wf = workflows.find(w => String(w.id) === String(currentReviewItem.workflowId));
    const stage = wf?.stages.find(s => s.name === currentReviewItem.currentStage);
    return stageReviewerOptions(stage);
  }, [stageReviewerOptions, workflows, currentReviewItem]);

  const workflowOptions = useMemo(() => {
    // Only workflows whose department scope covers the agenda's department
    // (empty scope = org-wide). No fallback to other departments' workflows.
    // The Super Admin (system administrator) bypasses scope and may submit
    // an agenda into ANY workflow — mirrored by the backend.
    const isSuper = user?.is_superuser || user?.role === 'Super Admin';
    const list = currentReviewItem && !isSuper
      ? workflows.filter(w => {
          const scope = w.departmentIds?.length
            ? w.departmentIds
            : w.departmentId ? [w.departmentId] : [];
          return !scope.length || scope.includes(currentReviewItem.departmentId);
        })
      : workflows;
    return list.map(w => ({ value: w.id, label: w.name }));
  }, [workflows, currentReviewItem, user]);

  // Whoever sees the decision panel must also pass the server check, so an
  // unauthorized user never gets a button that ends in a 403. The rule itself
  // lives in lib/stageAuth so the dashboard queue applies the identical test.
  const isUserAssignedToCurrentStage = useMemo(() => {
    if (!currentReviewItem) return false;
    return canActOnCurrentStage(currentReviewItem, workflows, user);
  }, [currentReviewItem, workflows, user]);

  // Human-readable "who can act here" summary for the current stage — shown to
  // users who are NOT eligible, instead of a decision panel that would 403.
  const currentStageEligibility = useMemo(() => {
    if (!currentReviewItem?.workflowId || !currentReviewItem.currentStage) return null;
    const workflow = workflows.find(w => String(w.id) === String(currentReviewItem.workflowId));
    const stage = workflow?.stages.find(s => s.name === currentReviewItem.currentStage);
    if (!stage) return null;
    const parts: string[] = [];
    if (stage.assignedRoles.length) parts.push(stage.assignedRoles.join(', '));
    (stage.assignedDepartments || []).forEach(d => {
      const deptName = d.departmentName
        || departments.find(dd => String(dd.id) === String(d.departmentId))?.name
        || `Department #${d.departmentId}`;
      if (d.memberIds?.length) {
        const names = (d.members || []).filter(m => d.memberIds.includes(String(m.id))).map(m => m.name);
        parts.push(names.length ? `${deptName} (${names.join(', ')})` : `${deptName} (specific members)`);
      } else {
        parts.push(`${deptName} (any member)`);
      }
    });
    return { stageName: stage.name, who: parts };
  }, [currentReviewItem, workflows, departments]);

  // ---- Create: file attachments ----
  const fileKind = (file: File): string => {
    const t = (file.type || '').toLowerCase();
    if (t === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'PDF';
    if (t.startsWith('video/')) return 'Video';
    if (t.startsWith('audio/')) return 'Audio';
    if (t.startsWith('image/')) return 'Image';
    if (/word|excel|spreadsheet|presentation|document|csv|text/.test(t)) return 'Document';
    return 'Other';
  };

  // Upload a picked file straight to S3 and remember its key; it is linked to the
  // agenda once the draft is saved.
  const uploadPendingFile: UploadProps['customRequest'] = async ({ file, onSuccess, onError }) => {
    const f = file as File;
    setUploadingCreate(true);
    try {
      const presign = await filesApi.presignUpload(f.name, f.type || 'application/octet-stream', 'agenda');
      await uploadToS3(presign.upload_url, f);
      setPendingFiles(prev => [...prev, {
        name: f.name,
        file_key: presign.key,
        content_type: f.type || undefined,
        size_bytes: f.size,
        kind: fileKind(f),
      }]);
      onSuccess?.({});
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Upload failed';
      message.error(msg);
      onError?.(new Error(msg));
    } finally {
      setUploadingCreate(false);
    }
  };

  // ---- Create ----
  const handleCreateAgenda = async (values: Record<string, string | { format: (f: string) => string }>) => {
    setCreating(true);
    try {
      const tpl = templates.find(t => t.id === values.templateId);
      const tplSections = parseTemplateSections(tpl?.html_layout)?.filter(s => s.kind !== 'header') || [];
      let content = '';
      if (tplSections.length > 0) {
        let letter = 0;
        content = tplSections.map(s => {
          const prefix = s.numbered ? `${String.fromCharCode(65 + letter++)}. ` : '';
          const val = (values[`section_${s.id}`] as string) || '';
          const bodyHtml = val.trim() ? val.replace(/\n/g, '<br/>') : '';
          return `<h3>${prefix}${s.title || 'Section'}</h3>${bodyHtml ? `<div>${bodyHtml}</div>` : ''}`;
        }).join('');
      } else if (tpl) {
        tpl.fields.forEach(field => {
          content += `<h3>${field}</h3><p>${(values[`field_${field}`] as string) || 'N/A'}</p>`;
        });
      } else {
        content = `<p>${(values.generalContent as string) || ''}</p>`;
      }
      const due = values.dueDate as { format: (f: string) => string } | undefined;
      // Department is auto-assigned (the creator's department, else the first
      // available) — it's no longer a form field but the backend still requires it.
      const defaultDeptId = user?.department_id ?? (departments[0] ? Number(departments[0].id) : undefined);
      if (!defaultDeptId) {
        message.error('No department is available to assign this agenda to.');
        setCreating(false);
        return;
      }
      const created = await agendaApi.create({
        title: values.title as string,
        department_id: defaultDeptId,
        template_id: values.templateId ? Number(values.templateId) : undefined,
        content,
        due_date: due ? due.format('YYYY-MM-DD') : undefined,
      });
      // Link any files uploaded in the form to the freshly created agenda.
      for (const pf of pendingFiles) {
        try {
          await agendaApi.addAttachment(Number(created.id), pf);
        } catch {
          message.warning(`Agenda created, but attaching "${pf.name}" failed.`);
        }
      }
      message.success(pendingFiles.length ? 'Agenda item created with attachments' : 'Agenda item created');
      createForm.resetFields();
      setSelectedTemplateId('');
      setPendingFiles([]);
      await refreshData();
      setViewMode('board');
      // Open the new item so the user can submit it for review.
      setSelectedAgendaIdForReview(String(created.id));
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to create agenda item');
    } finally {
      setCreating(false);
    }
  };

  // ---- Workflow actions ----
  const runAction = async (fn: () => Promise<unknown>, ok: string) => {
    if (!selectedAgendaIdForReview) return;
    setActionLoading(true);
    try {
      await fn();
      message.success(ok);
      setNewCommentsText('');
      await refreshData();
      await loadAgendaDetail(selectedAgendaIdForReview);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const id = () => Number(selectedAgendaIdForReview);

  const handleSubmit = () => {
    if (!submitWorkflowId) {
      message.warning('Select a workflow to submit into.');
      return;
    }
    return runAction(
      () => agendaApi.submit(id(), {
        workflow_id: Number(submitWorkflowId),
        reviewer_ids: reviewerIds.map(Number),
        comment: newCommentsText || undefined,
      }),
      'Submitted for review'
    );
  };
  const handleApprove = () => runAction(() => agendaApi.approve(id(), newCommentsText || undefined), 'Approved');
  // Open the "where does it go back?" popup, defaulting to the previous stage.
  const openRejectModal = () => {
    setSendBackTarget(previousStage ? String(previousStage.id) : '');
    setRejectModalOpen(true);
  };
  const handleReject = async () => {
    const targetLabel = rejectTargets.find(t => t.value === sendBackTarget)?.label;
    // Record the destination in the rejection note; route via the stage id.
    const note = targetLabel
      ? `↩ Send back to: ${targetLabel}${newCommentsText ? ` — ${newCommentsText}` : ''}`
      : (newCommentsText || undefined);
    const stageId = sendBackTarget ? Number(sendBackTarget) : undefined;
    await runAction(
      () => agendaApi.reject(id(), note, stageId),
      targetLabel && sendBackTarget ? `Rejected — sent back to ${targetLabel}` : 'Rejected',
    );
    setRejectModalOpen(false);
  };
  const handleRequestChanges = () => runAction(() => agendaApi.requestChanges(id(), newCommentsText || undefined), 'Changes requested');
  const handlePublish = () => runAction(async () => {
    // Attach the public recording link (if provided) before publishing.
    if (recordingUrl.trim() !== (currentReviewItem?.recordingUrl || '')) {
      await agendaApi.update(id(), { recording_url: recordingUrl.trim() || null });
    }
    return agendaApi.publish(id());
  }, 'Published');
  const handleSaveRecording = () =>
    runAction(
      () => agendaApi.update(id(), { recording_url: recordingUrl.trim() || null }),
      'Recorded meeting link saved',
    );
  // Drafter fixes a rejected/draft agenda by editing its content before re-submitting.
  // The saved content is section-built HTML (<h3>Title</h3><div>body</div>…). We
  // parse it back into plain-text sections so it edits the same way as the create
  // form — one text box per section, no raw HTML.
  const openEditContent = () => {
    const raw = currentReviewItem?.content || '';
    if (/<h3[^>]*>/i.test(raw)) {
      const chunks = raw.split(/(?=<h3[^>]*>)/i).filter(c => /<h3/i.test(c));
      const secs = chunks.map(chunk => {
        const m = chunk.match(/<h3[^>]*>([\s\S]*?)<\/h3>([\s\S]*)/i);
        return { title: m ? sectionToText(m[1]) : '', body: m ? sectionToText(m[2]) : '' };
      });
      setEditSections(secs.length ? secs : [{ title: '', body: sectionToText(raw) }]);
      setEditSectioned(secs.length > 0);
    } else {
      setEditSections([{ title: '', body: sectionToText(raw) }]);
      setEditSectioned(false);
    }
    setEditContentOpen(true);
  };
  const handleSaveContent = async () => {
    const rebuilt = editSectioned
      ? editSections.map(s => {
          const body = s.body.trim() ? `<div>${s.body.trim().replace(/\n/g, '<br/>')}</div>` : '';
          return `<h3>${(s.title || 'Section').trim()}</h3>${body}`;
        }).join('')
      : `<p>${(editSections[0]?.body || '').trim().replace(/\n/g, '<br/>')}</p>`;
    await runAction(
      () => agendaApi.update(id(), { content: rebuilt }),
      'Content updated',
    );
    setEditContentOpen(false);
  };
  const setSectionBody = (idx: number, val: string) =>
    setEditSections(prev => prev.map((x, i) => (i === idx ? { ...x, body: val } : x)));
  const handleTag = () => {
    if (!reviewerIds.length) { message.warning('Pick at least one reviewer.'); return; }
    return runAction(() => agendaApi.tagReviewers(id(), reviewerIds.map(Number), newCommentsText || undefined), 'Reviewers tagged');
  };
  const handleComment = () => {
    if (!newCommentsText.trim()) return;
    return runAction(() => agendaApi.addComment(id(), newCommentsText), 'Comment added');
  };
  const handleDelete = async (itemId: string) => {
    try {
      await agendaApi.remove(Number(itemId));
      message.success('Agenda item deleted');
      setSelectedAgendaIdForReview(null);
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to delete');
    }
  };

  // Kanban columns — neutral surfaces; status color via dot / badge / card accent.
  const NEUTRAL_COL = 'bg-slate-50/80 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800';
  const boardColumns = [
    { title: 'Draft', status: 'Draft', col: NEUTRAL_COL, dot: 'bg-slate-400', accent: 'before:bg-slate-400', badge: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100' },
    { title: 'Under Review', status: 'Under Review', col: NEUTRAL_COL, dot: 'bg-amber-500', accent: 'before:bg-amber-500', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200' },
    { title: 'Approved', status: 'Approved', col: NEUTRAL_COL, dot: 'bg-emerald-500', accent: 'before:bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/25 dark:text-emerald-200' },
    { title: 'Rejected', status: 'Rejected', col: NEUTRAL_COL, dot: 'bg-rose-500', accent: 'before:bg-rose-500', badge: 'bg-rose-100 text-rose-800 dark:bg-rose-500/25 dark:text-rose-200' },
    { title: 'Published', status: 'Published', col: NEUTRAL_COL, dot: 'bg-indigo-500', accent: 'before:bg-indigo-500', badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-200' },
  ];

  // ---------------------------------------------------------------- Board buckets
  //
  // The five statuses are the *organisation's* view of an item: "Under Review"
  // means some stage, somewhere, has still to sign off. Whoever runs the process
  // needs exactly that. Whoever works inside it needs a different question
  // answered — "is this still on me?" — and the raw status answers it wrongly: a
  // Creator whose agenda cleared its first review reads "Under Review" as though
  // nothing had happened, when their part is done and it is two stages further on.
  //
  // So the columns are filled from the reader's point of view. Overseers keep the
  // literal statuses; everyone else gets their own part's state, and the column
  // headers say which of the two they are looking at.
  // The rule itself lives in `lib/agendaBuckets`, shared with the workflow
  // tracker's counters: an item in "Approved" here must not read "Under Review"
  // there.
  const bucketCtx = { workflows, user, permissions };
  const boardBucketOf = (item: AgendaItem): string => agendaBucketOf(item, bucketCtx);
  const boardColumnHint = (status: string): string => bucketHint(status, permissions);

  const statusTagColor = (status: string): string => {
    if (status === 'Under Review') return 'warning';
    if (status === 'Approved') return 'success';
    if (status === 'Rejected') return 'error';
    if (status === 'Published') return 'processing';
    return 'default';
  };

  // At-a-glance status badge shown on agenda cards. "Under Review" reads as "Pending".
  const statusMeta = (status: string): { label: string; cls: string; dot: string } => {
    switch (status) {
      case 'Under Review': return { label: 'Pending', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200', dot: 'bg-amber-500' };
      case 'Approved': return { label: 'Approved', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200', dot: 'bg-emerald-500' };
      case 'Rejected': return { label: 'Rejected', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200', dot: 'bg-rose-500' };
      case 'Published': return { label: 'Published', cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200', dot: 'bg-indigo-500' };
      // Draft was the one weak pair here — grey-on-grey next to the saturated
      // text the other four use, and unreadable at the 10px the calendar sets it in.
      default: return { label: 'Draft', cls: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100', dot: 'bg-slate-500' };
    }
  };
  const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
    const m = statusMeta(status);
    return (
      <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${m.cls}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />{m.label}
      </span>
    );
  };

  // One implementation of the row controls for the list table and its mobile
  // cards, so the delete permission cannot drift between the two.
  const agendaRowActions = (record: AgendaItem) => {
    const canDelete = isAdmin || (isCreator && record.status === 'Draft' && record.createdBy === user?.name);
    return (
      <Space>
        <Button type="link" className="!px-0" onClick={() => setSelectedAgendaIdForReview(record.id)}>Open</Button>
        {canDelete && (
          <Popconfirm title="Delete this agenda item?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => handleDelete(record.id)}>
            <Button type="text" danger icon={<DeleteOutlined />} title="Delete" />
          </Popconfirm>
        )}
      </Space>
    );
  };

  const tableColumns = [
    { title: 'Agenda Item Title', dataIndex: 'title', key: 'title', render: (text: string) => <span className="font-semibold text-slate-800 dark:text-slate-200">{text}</span> },
    { title: 'Template', dataIndex: 'templateName', key: 'templateName' },
    { title: 'Created By', dataIndex: 'createdBy', key: 'createdBy' },
    {
      title: 'Status', dataIndex: 'status', key: 'status',
      render: (status: string) => <Tag color={statusTagColor(status)}>{status}</Tag>
    },
    { title: 'Stage', dataIndex: 'currentStage', key: 'currentStage', render: (stage: string) => <Tag color="blue">{stage}</Tag> },
    {
      // A date is one unit: without this the browser treats the hyphens in
      // "2026-08-14" as break opportunities and splits it across two lines as
      // soon as the column is squeezed (zooming in does exactly that).
      title: 'Due Date', dataIndex: 'dueDate', key: 'dueDate', width: 130,
      onHeaderCell: () => ({ className: 'whitespace-nowrap' }),
      render: (d: string) => <span className="whitespace-nowrap">{d || '—'}</span>,
    },
    {
      title: 'Actions', key: 'actions', width: 160,
      render: (_: unknown, record: AgendaItem) => agendaRowActions(record)
    }
  ];

  // ---------------------------------------------------------------- Review screen
  if (selectedAgendaIdForReview) {
    if (detailLoading && !currentReviewItem) {
      return <div className="flex justify-center py-20"><Spin size="large" /></div>;
    }
    if (!currentReviewItem) {
      return (
        <div className="space-y-4">
          <Button icon={<ArrowLeftOutlined />} onClick={() => setSelectedAgendaIdForReview(null)}>Back to Queue</Button>
          <Empty description="Agenda item not found" />
        </div>
      );
    }
    const status = currentReviewItem.status;
    const isMine = !!user?.name && currentReviewItem.createdBy === user.name;
    // A rejected item is owned by whoever the stage sent it back to — that can be
    // the creator OR the stage's assignees, so stage authorization counts as well.
    const ownsThisItem = isMine || (status === 'Rejected' && isUserAssignedToCurrentStage);

    const canEditContent = (status === 'Draft' || status === 'Rejected')
      && (mayEditAny || (mayEditOwn && ownsThisItem));
    const canDeleteItem = mayDeleteAny || (mayDeleteOwnDraft && isMine && status === 'Draft');
    const canSubmitThis = (status === 'Draft' || status === 'Rejected')
      && maySubmit && (mayEditAny || ownsThisItem);
    const canPublishThis = status === 'Approved' && mayPublish;

    // Nothing is buried in a menu any more: every action on the item is a real
    // button in the bar under the title, grouped by intent so the bar stays
    // scannable and each group wraps as a unit instead of splitting mid-way.
    type BarAction = {
      key: string;
      icon: React.ReactNode;
      label: string;
      hint: string;
      onClick: () => void;
      disabled?: boolean;
      danger?: boolean;
      primary?: boolean;
      busy?: boolean;
    };

    const documentActions: BarAction[] = [
      {
        key: 'pdf:doc',
        icon: <FilePdfOutlined />,
        label: 'PDF',
        hint: 'Download this agenda as a PDF (document only)',
        onClick: () => downloadServerPdf(false),
        primary: true,
        busy: downloadingPdf,
      },
      {
        key: 'pdf:continuous',
        icon: <PaperClipOutlined />,
        label: 'PDF + files',
        hint: hasPdfAttachment
          ? 'Download the PDF with the attached PDFs appended continuously'
          : 'No PDF attachment to append yet',
        onClick: () => downloadServerPdf(true),
        disabled: !hasPdfAttachment,
        busy: downloadingPdf && hasPdfAttachment,
      },
      {
        key: 'pdf:print',
        icon: <PrinterOutlined />,
        label: 'Print',
        hint: 'Quick print through the browser',
        onClick: () => printAgendaDocument(displayContent || renderedContent || ''),
      },
      {
        key: 'html:view',
        icon: <LinkOutlined />,
        label: 'Share link',
        hint: 'Open a shareable link to the rendered PDF',
        onClick: () => { openHtml(); },
      },
    ];

    const accessibilityActions: BarAction[] = [
      {
        key: 'html:preview',
        icon: <EyeOutlined />,
        label: 'ADA preview',
        hint: 'Open the accessible (ADA) HTML version in a new tab',
        onClick: () => { previewAccessibleHtml(); },
      },
      {
        key: 'html:download',
        icon: <Html5Outlined />,
        label: 'HTML file',
        hint: 'Download the accessible (ADA) HTML file',
        onClick: () => { downloadHtml(); },
      },
    ];

    const manageActions: BarAction[] = [
      ...(canEditContent ? [{
        key: 'edit',
        icon: <EditOutlined />,
        label: status === 'Rejected' ? 'Revise content' : 'Edit content',
        hint: status === 'Rejected' ? 'Fix the issues raised in the review' : 'Edit the agenda content',
        onClick: openEditContent,
      }] : []),
      ...(canDeleteItem ? [{
        key: 'delete',
        icon: <DeleteOutlined />,
        label: 'Delete',
        hint: 'Delete this agenda item',
        danger: true,
        onClick: () => {
          modal.confirm({
            title: 'Delete this agenda item?',
            content: currentReviewItem.title,
            okText: 'Delete',
            okButtonProps: { danger: true },
            onOk: () => handleDelete(currentReviewItem.id),
          });
        },
      }] : []),
    ];

    // One labelled cluster of the action bar. The buttons wrap inside their own
    // group, so a narrow screen breaks the bar at group boundaries instead of
    // overflowing — every action stays reachable at every width.
    const actionGroup = (label: string, actions: BarAction[]) => (
      <div className="flex items-center gap-2 min-w-0">
        <span className="hidden xl:inline text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 shrink-0">
          {label}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {actions.map(a => (
            <Button
              key={a.key}
              title={a.hint}
              icon={a.icon}
              danger={a.danger}
              disabled={a.disabled}
              loading={a.busy}
              type={a.primary ? 'primary' : 'default'}
              onClick={a.onClick}
            >
              {a.label}
            </Button>
          ))}
        </div>
      </div>
    );

    // Facts strip under the title. Status/stage/due already live in the header,
    // so these are the remaining provenance facts — no duplication.
    const facts: { icon: React.ReactNode; label: string; value: string; accent?: string }[] = [
      { icon: <FileTextOutlined />, label: 'Template', value: currentReviewItem.templateName || '—' },
      { icon: <UserOutlined />, label: 'Created by', value: currentReviewItem.createdBy || '—' },
      { icon: <ClockCircleOutlined />, label: 'Created on', value: currentReviewItem.createdAt || '—' },
      { icon: <CalendarOutlined />, label: 'Due date', value: currentReviewItem.dueDate || '—', accent: 'text-rose-600 dark:text-rose-400' },
    ];

    // Card headings share one shape across the right-hand column.
    const cardTitle = (icon: React.ReactNode, text: string) => (
      <span className="flex items-center gap-2 text-sm font-bold leading-none">
        <span className="text-indigo-500 dark:text-indigo-400 flex items-center">{icon}</span>
        {text}
      </span>
    );

    return (
      <div className="space-y-4 animate-fadeIn">
        {/* ── Review header: what this item is, then every action in plain sight.
            Identity on top, action bar below — one baseline each, so nothing
            jostles as buttons appear or disappear with permissions. ── */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <div className="flex items-center gap-3 px-3 sm:px-4 py-3">
            <Button
              icon={<ArrowLeftOutlined />}
              onClick={() => setSelectedAgendaIdForReview(null)}
              className="shrink-0"
            >
              Back
            </Button>
            <div className="min-w-0 flex-1">
              <h2
                className="m-0 text-base sm:text-lg font-bold leading-tight text-slate-800 dark:text-slate-100 truncate"
                title={currentReviewItem.title}
              >
                {currentReviewItem.title}
              </h2>
              <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1.5 leading-none">
                <StatusBadge status={status} />
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 min-w-0">
                  <BranchesOutlined className="text-slate-400 dark:text-slate-500" />
                  <span className="truncate">{currentReviewItem.currentStage || 'No stage'}</span>
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  <CalendarOutlined className="text-slate-400 dark:text-slate-500" />
                  Due
                  <span className="text-rose-600 dark:text-rose-400">{currentReviewItem.dueDate || '—'}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Action bar — no menu, no hidden items. */}
          <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40 px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
            {actionGroup('Document', documentActions)}
            {actionGroup('Accessible', accessibilityActions)}
            {manageActions.length > 0 && actionGroup('Manage', manageActions)}
          </div>
        </div>

        <Row gutter={[16, 16]}>
          <Col xs={24} lg={16}>
            {/* No card title: the item's name is already the heading of the
                toolbar above, and repeating it cost a full card header row. */}
            <Card variant="borderless" className="shadow-sm">
              {/* Facts strip — one row on a wide screen, 2×2 on a narrow one.
                  Fixed cells with a shared label/value rhythm, so the values sit
                  on one baseline instead of drifting with their text length. */}
              <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden mb-4">
                {facts.map((f, i) => (
                  <div
                    key={f.label}
                    className={`flex items-start gap-2 px-3 py-2.5 bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800
                      ${i % 2 === 1 ? 'border-l' : ''} lg:border-l lg:first:border-l-0 ${i > 1 ? 'border-t lg:border-t-0' : ''}`}
                  >
                    <span className="mt-0.5 text-slate-400 dark:text-slate-500 shrink-0">{f.icon}</span>
                    <span className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 leading-none mb-1.5">
                        {f.label}
                      </span>
                      <span
                        className={`block text-sm font-semibold truncate ${f.accent || 'text-slate-700 dark:text-slate-200'}`}
                        title={f.value}
                      >
                        {f.value}
                      </span>
                    </span>
                  </div>
                ))}
              </div>

              {/* Preview toolbar — heading left, every preview control right, all
                  on one aligned row. Only the chrome around the document changed;
                  the rendered document itself is untouched. */}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-3">
                <h3 className="m-0 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 shrink-0">
                  <FileTextOutlined className="text-indigo-500 dark:text-indigo-400" />
                  Agenda Content
                </h3>
                <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
                  <Input
                    allowClear
                    size="small"
                    prefix={<SearchOutlined className="text-slate-400" />}
                    placeholder="Find in document…"
                    value={previewSearch}
                    onChange={(e) => setPreviewSearch(e.target.value)}
                    className="w-40 sm:w-48"
                  />
                  {hasPdfAttachment && (
                    <Segmented
                      size="small"
                      value={previewMode}
                      onChange={(v) => setPreviewMode(v as 'document' | 'merged')}
                      options={[
                        { label: 'Document', value: 'document' },
                        { label: 'Continuous PDF', value: 'merged' },
                      ]}
                    />
                  )}
                  {previewMode === 'merged' && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      <Switch size="small" checked={adaReading} onChange={setAdaReading} />
                      ADA reading view
                    </span>
                  )}
                  {previewMode === 'document' && (
                    <span className="inline-flex items-center gap-2">
                      {translatingContent && <Spin size="small" />}
                      <Segmented
                        size="small"
                        value={contentLang}
                        onChange={(v) => setContentLang(v as 'Original' | 'EN' | 'ES' | 'FR' | 'ZH')}
                        options={[
                          { label: 'Original', value: 'Original' },
                          { label: 'English', value: 'EN' },
                          { label: 'Español', value: 'ES' },
                          { label: 'Français', value: 'FR' },
                          { label: '中文', value: 'ZH' },
                        ]}
                      />
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 shadow-inner mb-4 overflow-hidden bg-white relative">
                {previewMode === 'merged' ? (
                  loadingMerged ? (
                    <div className="flex flex-col items-center justify-center gap-2 text-slate-400 dark:text-slate-400" style={{ height: '600px' }}>
                      <Spin /> <span className="text-xs">Preparing the accessible continuous document…</span>
                    </div>
                  ) : mergedAdaHtml ? (
                    <iframe
                      ref={previewIframeRef}
                      title={`${currentReviewItem.title} continuous accessible document`}
                      srcDoc={mergedAdaHtml}
                      onLoad={() => { highlightPreview(previewSearch); restoreScroll(); }}
                      className="w-full border-none bg-white"
                      // Tall on desktop, but never taller than the screen on a
                      // phone — an 720px frame inside a scrolling page is a trap.
                      style={{ height: 'min(720px, 80vh)' }}
                    />
                  ) : (
                    <div className="flex items-center justify-center text-slate-400 dark:text-slate-400 text-xs" style={{ height: '600px' }}>Accessible view unavailable.</div>
                  )
                ) : (
                  <iframe
                    ref={previewIframeRef}
                    title={`${currentReviewItem.title} document`}
                    srcDoc={displayContent || renderedContent || '<p style="padding:24px;color:#94a3b8">No content.</p>'}
                    onLoad={() => { highlightPreview(previewSearch); restoreScroll(); }}
                    className="w-full border-none bg-white"
                    style={{ height: 'min(600px, 75vh)' }}
                  />
                )}
              </div>

              <div className="flex items-center gap-2 mt-5 mb-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <h3 className="m-0 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                  <PaperClipOutlined className="text-indigo-500 dark:text-indigo-400" />
                  Attachments &amp; Media
                </h3>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  {currentReviewItem.attachments.length}
                </span>
              </div>
              <MediaManager
                itemId={currentReviewItem.id}
                attachments={currentReviewItem.attachments}
                canEdit={status !== 'Published' && !isViewer}
                onChanged={() => loadAgendaDetail(currentReviewItem.id)}
              />
            </Card>
          </Col>

          <Col xs={24} lg={8}>
            <div className="space-y-4">
              {/* Draft → submit for review. Gated on the submit capability plus
                  ownership of this particular item, not on the role name. */}
              {canSubmitThis && (
                <Card
                  title={cardTitle(status === 'Rejected' ? <EditOutlined /> : <SendOutlined />, status === 'Rejected' ? 'Fix & Re-submit' : 'Submit for Review')}
                  variant="borderless"
                  className="shadow-md ring-1 ring-indigo-200 dark:ring-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/20"
                >
                  <div className="space-y-3">
                     {status === 'Rejected' && (
                       <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border border-rose-100 dark:border-rose-500/20 rounded-lg px-3 py-2.5">
                         <p className="m-0">This agenda was sent back. Edit the content to fix the issues, then re-submit.</p>
                         <Button size="small" type="primary" icon={<EditOutlined />} onClick={openEditContent} className="mt-2 bg-amber-500 hover:bg-amber-400 border-none">Edit Content</Button>
                       </div>
                     )}
                     <p className="text-xs text-slate-500 dark:text-slate-400 m-0">Choose the approval workflow and (optionally) tag specific reviewers.</p>
                     <Select
                       className="w-full"
                       placeholder="Select workflow"
                       value={submitWorkflowId}
                       onChange={(v) => { setSubmitWorkflowId(v); setReviewerIds([]); }}
                       options={workflowOptions}
                     />
                     <Select
                       className="w-full"
                       mode="multiple"
                       disabled={!submitWorkflowId}
                       placeholder={
                         !submitWorkflowId
                           ? 'Select a workflow first'
                           : submitTargetStage
                           ? `Tag reviewers for “${submitTargetStage.name}” (optional)`
                           : 'Tag reviewers (optional)'
                       }
                       value={reviewerIds}
                       onChange={setReviewerIds}
                       options={submitReviewerOptions ?? memberOptions}
                       maxTagCount={2}
                     />
                     {submitWorkflowId && submitTargetStage && (
                       <div className="text-[11px] text-slate-400 dark:text-slate-500 -mt-1">
                         {submitReviewerOptions
                           ? `Showing the ${submitReviewerOptions.length} member${submitReviewerOptions.length === 1 ? '' : 's'} authorized for the “${submitTargetStage.name}” stage. Left empty, its assignees are notified automatically.`
                           : `The “${submitTargetStage.name}” stage is unrestricted — anyone can be tagged.`}
                       </div>
                     )}
                     <Input.TextArea rows={2} placeholder="Note (optional)" value={newCommentsText} onChange={e => setNewCommentsText(e.target.value)} />
                     <Button type="primary" block icon={<SendOutlined />} loading={actionLoading} onClick={handleSubmit}>Submit for Review</Button>
                  </div>
                </Card>
              )}

              {/* Under review, but this user can't act on the current stage →
                  no decision buttons; explain who is eligible instead. */}
              {status === 'Under Review' && !isUserAssignedToCurrentStage && (
                <Card variant="borderless" className="shadow-sm bg-slate-50 dark:bg-slate-900/60">
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-lg shrink-0 bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center">
                      <ClockCircleOutlined />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                        Awaiting review at &ldquo;{currentStageEligibility?.stageName || currentReviewItem.currentStage}&rdquo;
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {currentStageEligibility?.who.length
                          ? <>Only <span className="font-semibold text-slate-700 dark:text-slate-300">{currentStageEligibility.who.join(' · ')}</span> can approve or reject this stage.</>
                          : 'Only the reviewers assigned to this stage can approve or reject it.'}
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {/* Under review → decision + tagging */}
              {status === 'Under Review' && isUserAssignedToCurrentStage && (
                <Card title={cardTitle(<SolutionOutlined />, 'Review Decision')} variant="borderless" className="shadow-md ring-1 ring-indigo-200 dark:ring-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/20">
                  <div className="space-y-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400 m-0">Provide feedback and record your decision. Advancement follows the stage&apos;s approval rule.</p>
                    <Input.TextArea placeholder="Approval note, rejection justification, or requested changes..." rows={4} value={newCommentsText} onChange={(e) => setNewCommentsText(e.target.value)} />
                    {/* Full-width, equal-height decisions — one column, one edge. */}
                    <div className="grid gap-2">
                      <Button block type="primary" icon={<CheckCircleOutlined />} loading={actionLoading} onClick={handleApprove} className="bg-emerald-600 hover:bg-emerald-500 border-none">Approve</Button>
                      <Button block type="dashed" icon={<ExclamationCircleOutlined />} loading={actionLoading} onClick={handleRequestChanges}>Request Changes</Button>
                      <Button block danger type="primary" icon={<CloseCircleOutlined />} loading={actionLoading} onClick={openRejectModal}>Reject &amp; send back</Button>
                    </div>
                    <Divider className="!my-2" />
                    <div className="grid gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">Bring in more reviewers</span>
                      <Select className="w-full" mode="multiple" placeholder="Tag more reviewers" value={reviewerIds} onChange={setReviewerIds} options={reviewPanelReviewerOptions ?? memberOptions} maxTagCount={2} />
                      <Button block icon={<UsergroupAddOutlined />} loading={actionLoading} onClick={handleTag}>Tag Reviewers</Button>
                    </div>
                  </div>
                </Card>
              )}

              {/* Reject → ask which stage the agenda is sent back to */}
              <Modal
                title={<span className="flex items-center gap-2"><CloseCircleOutlined className="text-rose-500" /> Reject &amp; send back</span>}
                open={rejectModalOpen}
                onCancel={() => setRejectModalOpen(false)}
                okText="Confirm rejection"
                okButtonProps={{ danger: true, loading: actionLoading }}
                onOk={handleReject}
                destroyOnHidden
              >
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Choose which stage this agenda should return to. The team responsible for that
                  stage will see it back in their queue and can fix and re-submit it.
                </p>
                <div className="mb-3">
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">Send back to</label>
                  <Select
                    className="w-full"
                    placeholder="Select a stage"
                    value={sendBackTarget || undefined}
                    onChange={(v) => setSendBackTarget(v ?? '')}
                    options={rejectTargets}
                  />
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
                    From <strong>{currentReviewItem?.currentStage}</strong> →{' '}
                    <strong className="text-rose-600 dark:text-rose-400">
                      {rejectTargets.find(t => t.value === sendBackTarget)?.label || 'select a stage'}
                    </strong>
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-1">Reason (recommended)</label>
                  <Input.TextArea
                    rows={3}
                    placeholder="Explain what needs to be fixed before it can move forward again..."
                    value={newCommentsText}
                    onChange={(e) => setNewCommentsText(e.target.value)}
                  />
                </div>
              </Modal>

              {/* Edit content — drafter fixes a rejected/draft agenda before re-submitting */}
              <Modal
                title={<span className="flex items-center gap-2"><EditOutlined className="text-indigo-500" /> Edit agenda content</span>}
                open={editContentOpen}
                onCancel={() => setEditContentOpen(false)}
                okText="Save content"
                okButtonProps={{ loading: actionLoading }}
                onOk={handleSaveContent}
                width={760}
                destroyOnHidden
              >
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Fix the issues raised in the review, then save. After saving you can re-submit it for review below.
                </p>
                {editSectioned ? (
                  <div className="space-y-4 max-h-[58vh] overflow-y-auto pr-1">
                    {editSections.map((s, idx) => (
                      <div key={idx}>
                        <label className="text-[12px] font-semibold text-slate-700 dark:text-slate-200 block mb-1">
                          {s.title || `Section ${idx + 1}`}
                        </label>
                        <Input.TextArea
                          value={s.body}
                          onChange={(e) => setSectionBody(idx, e.target.value)}
                          autoSize={{ minRows: 3, maxRows: 12 }}
                          placeholder="Enter this section's text…"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <Input.TextArea
                    value={editSections[0]?.body || ''}
                    onChange={(e) => setSectionBody(0, e.target.value)}
                    autoSize={{ minRows: 12, maxRows: 24 }}
                    placeholder="Agenda content…"
                  />
                )}
                <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-2">
                  Plain text — just type. Line breaks are kept. The document preview updates after you save.
                </div>
              </Modal>

              {/* Pre-publish stage → let whoever will publish paste the link early */}
              {mayPublish && status === 'Under Review' && isAtPrePublishStage && (
                <Card title={cardTitle(<YoutubeOutlined />, 'Recorded Meeting Link')} variant="borderless" className="shadow-sm ring-1 ring-rose-200 dark:ring-rose-900/50">
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-1"><YoutubeOutlined className="text-rose-500" /> YouTube link (shown on the public site)</label>
                  <Input
                    placeholder="https://www.youtube.com/watch?v=…"
                    value={recordingUrl}
                    onChange={(e) => setRecordingUrl(e.target.value)}
                    allowClear
                  />
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 mb-3">Optional — paste it now at the last stage before publish; it will appear on the public landing page once published.</div>
                  <Button block icon={<YoutubeOutlined />} loading={actionLoading} onClick={handleSaveRecording}>Save recording link</Button>
                </Card>
              )}

              {/* Approved → publish */}
              {canPublishThis && (
                <Card title={cardTitle(<CloudUploadOutlined />, 'Ready to Publish')} variant="borderless" className="shadow-md ring-1 ring-emerald-200 dark:ring-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20">
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 mt-0">All approvals are complete. Publish to the public record.</p>
                  <div className="mb-3">
                    <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-1"><YoutubeOutlined className="text-rose-500" /> Recorded meeting link (YouTube)</label>
                    <Input
                      placeholder="https://www.youtube.com/watch?v=…  (shown on the public site)"
                      value={recordingUrl}
                      onChange={(e) => setRecordingUrl(e.target.value)}
                      allowClear
                    />
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">Optional — paste the YouTube link of the recorded Zoom meeting; it will appear on the public landing page.</div>
                  </div>
                  <Button type="primary" block icon={<CloudUploadOutlined />} loading={actionLoading} onClick={handlePublish} className="bg-indigo-600 hover:bg-indigo-500 border-none">Publish Agenda</Button>
                </Card>
              )}

              {/* Schedule automated stage-advance / publish / reminders */}
              {can(permissions, 'workflow.manage') && status !== 'Published' && (
                <ScheduleManager targetType="Agenda" targetId={Number(currentReviewItem.id)} />
              )}

              {/* Reviewers status */}
              {currentReviewItem.reviews && currentReviewItem.reviews.length > 0 && (
                <Card title={cardTitle(<TeamOutlined />, 'Reviewer Decisions')} variant="borderless" className="shadow-sm">
                  <div className="space-y-2">
                    {currentReviewItem.reviews.map(r => (
                      <div key={r.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-300 truncate">{r.user.name}</span>
                        <Tag color={r.decision === 'Approved' ? 'success' : r.decision === 'Rejected' ? 'error' : r.decision === 'Changes Requested' ? 'warning' : 'default'} className="!m-0 shrink-0">{r.decision}</Tag>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              <Card title={cardTitle(<HistoryOutlined />, 'Approval Trail & History')} variant="borderless" className="shadow-sm">
                <Timeline
                  mode="start"
                  items={currentReviewItem.history.map(hist => {
                    let dotColor = 'blue';
                    if (hist.action === 'Created') dotColor = 'gray';
                    else if (hist.action === 'Approved') dotColor = 'green';
                    else if (hist.action === 'Published') dotColor = 'indigo';
                    else if (hist.action === 'Rejected') dotColor = 'red';
                    else if (hist.action === 'Changes Requested') dotColor = 'orange';
                    return {
                      key: hist.id,
                      color: dotColor,
                      content: (
                        <>
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{hist.action} by {hist.user}</div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-400">{hist.role} • {hist.date}</div>
                          {hist.comment && (
                            <div className="mt-1 p-2 rounded bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 text-[11px] italic text-slate-500 dark:text-slate-400">&quot;{hist.comment}&quot;</div>
                          )}
                        </>
                      ),
                    };
                  })}
                />
              </Card>

              <Card
                title={cardTitle(<CommentOutlined />, 'Discussion')}
                extra={<span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">{currentReviewItem.comments.length}</span>}
                variant="borderless"
                className="shadow-sm"
              >
                <div className="space-y-3 max-h-64 overflow-y-auto pr-1 mb-3">
                  {currentReviewItem.comments.length > 0 ? (
                    currentReviewItem.comments.map(c => (
                      <div key={c.id} className="p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-800 text-xs">
                        <div className="flex justify-between items-baseline gap-2 mb-1">
                          <span className="font-bold text-slate-800 dark:text-slate-200 truncate">{c.author}</span>
                          <span className="text-[10px] text-slate-400 dark:text-slate-400 shrink-0">{c.date}</span>
                        </div>
                        <div className="text-[10px] text-indigo-500 mb-1.5">{c.role}</div>
                        <div className="text-slate-600 dark:text-slate-400 italic break-words">&quot;{c.text}&quot;</div>
                      </div>
                    ))
                  ) : (
                    <div className="text-slate-400 dark:text-slate-400 text-center py-6 text-xs">No discussion yet.</div>
                  )}
                </div>
                {(status === 'Draft' || status === 'Under Review' || status === 'Approved') && !isViewer && (
                  <Space.Compact className="w-full">
                    <Input placeholder="Add a comment..." value={newCommentsText} onChange={e => setNewCommentsText(e.target.value)} onPressEnter={handleComment} />
                    <Button type="primary" icon={<SendOutlined />} onClick={handleComment} loading={actionLoading}>Post</Button>
                  </Space.Compact>
                )}
              </Card>
            </div>
          </Col>
        </Row>
      </div>
    );
  }

  // ---------------------------------------------------------------- List / board / create
  return (
    <div className="space-y-4 animate-fadeIn">
      <style>{`
        /* Day cells are short once the month grid is fitted to the viewport, so the
           per-day overflow uses a hairline scrollbar instead of the chunky default. */
        .cal-day-scroll { scrollbar-width: thin; }
        .cal-day-scroll::-webkit-scrollbar { width: 4px; }
        .cal-day-scroll::-webkit-scrollbar-thumb { background: rgba(100,116,139,.35); border-radius: 4px; }
        .cal-day-scroll::-webkit-scrollbar-track { background: transparent; }
      `}</style>
      {/* Plain heading, no card chrome — same shape as Templates/Members/Workflows,
          and it hands the ~90px the card used to take back to the board. */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold m-0 text-slate-800 dark:text-slate-100 leading-tight">Meeting Agendas Pipeline</h2>
          <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm m-0">Draft, track progress, review clauses, and authorize publication of official council agenda files.</p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 lg:shrink-0">
          <div className="overflow-x-auto">
            <Segmented
              className="min-w-max"
              value={viewMode === 'create' ? 'board' : viewMode}
              onChange={(v) => setViewMode(v as 'board' | 'list' | 'calendar')}
              options={[
                { value: 'board', label: <span title="Pipeline Board">Pipeline Board</span>, icon: <AppstoreOutlined /> },
                { value: 'list', label: <span title="Search Table">Search Table</span>, icon: <UnorderedListOutlined /> },
                { value: 'calendar', label: <span title="Calendar">Calendar</span>, icon: <CalendarOutlined /> },
              ]}
            />
          </div>
          {canCreateAgenda && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setViewMode('create')} className="w-full sm:w-auto shrink-0">
              {isCityClerk && !isAdmin ? 'Request Agenda' : 'Create Agenda Item'}
            </Button>
          )}
        </div>
      </div>

      {viewMode === 'create' && (
        <Card title="Draft New Agenda Item" variant="borderless" className="shadow-sm">
          <Form form={createForm} layout="vertical" onFinish={handleCreateAgenda}>
            <Row gutter={16}>
              <Col xs={24} md={16}>
                <Form.Item name="title" label="Agenda Item Title" rules={[{ required: true, message: 'Please enter title' }]}>
                  <Input placeholder="e.g. Resolution to Install Crosswalks near Oakridge Elementary" />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                {/* Optional on a draft. It was `required`, and since "Save Draft"
                    submits the form, that validation blocked the save outright —
                    the button appeared to do nothing. A draft is by definition
                    unfinished; completeness is enforced at submit-for-review. */}
                <Form.Item name="dueDate" label="Due Date (Target Meeting Date)">
                  <DatePicker className="w-full" />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={16}>
              <Col xs={24}>
                <Form.Item name="templateId" label="Legislative Template">
                  <Select placeholder="Choose Layout (optional)" allowClear onChange={(v) => setSelectedTemplateId(v || '')} options={templates.map(t => ({ value: t.id, label: t.name }))} />
                </Form.Item>
              </Col>
            </Row>

            <Divider titlePlacement="left">Content</Divider>
            {editableSections.length > 0 ? (
              <div className="space-y-4 p-6 bg-slate-50 dark:bg-slate-900 rounded-xl mb-6">
                <p className="text-xs text-indigo-500 font-semibold mb-2">
                  Sections for template: {selectedTemplate?.name} ({editableSections.length})
                </p>
                {editableSections.map(s => {
                  const numberedBefore = editableSections.filter((x, idx) => x.numbered && idx < editableSections.indexOf(s)).length;
                  const letter = s.numbered ? `${String.fromCharCode(65 + numberedBefore)}. ` : '';
                  return (
                    <Form.Item
                      key={s.id}
                      name={`section_${s.id}`}
                      initialValue={sectionToText(s.body)}
                      label={<span className="font-semibold">{letter}{s.title || 'Untitled Section'}</span>}
                    >
                      <Input.TextArea autoSize={{ minRows: 2, maxRows: 8 }} placeholder={`Standard text for ${s.title || 'this section'}…`} />
                    </Form.Item>
                  );
                })}
              </div>
            ) : selectedTemplate && selectedTemplate.fields && selectedTemplate.fields.length > 0 ? (
              <div className="space-y-4 p-6 bg-slate-50 dark:bg-slate-900 rounded-xl mb-6">
                <p className="text-xs text-indigo-500 font-semibold mb-4">Required fields for template: {selectedTemplate.name}</p>
                {selectedTemplate.fields.map(field => (
                  <Form.Item key={field} name={`field_${field}`} label={field}>
                    <Input.TextArea rows={3} placeholder={`Input content detailing ${field.toLowerCase()}...`} />
                  </Form.Item>
                ))}
              </div>
            ) : (
              <Form.Item name="generalContent" label="General Text Editor">
                <Input.TextArea rows={8} placeholder="Draft the body contents of the agenda here..." />
              </Form.Item>
            )}

            <Divider titlePlacement="left">Attachments (PDF & files)</Divider>
            <Upload.Dragger
              customRequest={uploadPendingFile}
              showUploadList={false}
              multiple
              disabled={uploadingCreate}
              accept="application/pdf,video/*,audio/*,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
              className="!mb-4"
            >
              <p className="ant-upload-drag-icon"><InboxOutlined className="!text-indigo-500" /></p>
              <p className="ant-upload-text font-semibold">Click or drag a PDF (or other file) to attach</p>
              <p className="ant-upload-hint text-xs">PDFs can be appended continuously inside the agenda document when you download it.</p>
            </Upload.Dragger>
            {uploadingCreate && <div className="text-xs text-indigo-500 mb-3 flex items-center gap-2"><Spin size="small" /> Uploading…</div>}
            {pendingFiles.length > 0 && (
              <div className="space-y-2 mb-4">
                {pendingFiles.map((pf, i) => (
                  <div key={pf.file_key} className="flex items-center justify-between gap-3 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                    <span className="flex items-center gap-2 min-w-0 text-xs">
                      <FilePdfOutlined className={pf.kind === 'PDF' ? 'text-rose-500' : 'text-slate-400 dark:text-slate-400'} />
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">{pf.name}</span>
                      <Tag className="!m-0">{pf.kind}</Tag>
                    </span>
                    <Button type="text" size="small" danger icon={<CloseOutlined />} onClick={() => setPendingFiles(prev => prev.filter((_, idx) => idx !== i))} />
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Only a title is needed to save a draft. You can fill in the date, content and
                attachments before submitting it for review.
              </span>
              <div className="flex justify-end gap-2 shrink-0">
                <Button onClick={() => { setPendingFiles([]); setViewMode('board'); }}>Cancel</Button>
                <Button type="primary" htmlType="submit" loading={creating} disabled={uploadingCreate}>Save Draft</Button>
              </div>
            </div>
          </Form>
        </Card>
      )}

      {viewMode === 'board' && (
        <Row gutter={[16, 16]} wrap={false} className="overflow-x-auto pb-4">
          {boardColumns.map(col => {
            const items = agendaItems.filter(item => boardBucketOf(item) === col.status);
            return (
              <Col key={col.status} xs={20} sm={12} lg={5} style={{ flex: '1 0 0%', minWidth: '248px' }}>
                {/* Height follows the window rather than a fixed 620px: the columns
                    end at the fold and scroll internally, so a quiet column is not a
                    block of dead space and a busy one does not push the page down.
                    Offset = header + content padding + the heading row above. */}
                {/* The 208px offset is the desktop chrome. On phones the header and
                    the toolbar above the board both wrap, so the columns get a
                    plain viewport-relative height there instead of a clipped one. */}
                <div className={`rounded-2xl border shadow-sm flex flex-col h-[65vh] lg:h-[calc(100vh-208px)] min-h-[340px] overflow-hidden ${col.col}`}>
                  <div className="flex justify-between items-center px-4 py-3 bg-white/60 dark:bg-slate-950/30 backdrop-blur-sm border-b border-black/5 dark:border-white/10">
                    <Tooltip title={boardColumnHint(col.status)}>
                      <span className="flex items-center gap-2 font-bold text-sm text-slate-800 dark:text-slate-100 cursor-help">
                        <span className={`w-2.5 h-2.5 rounded-full ${col.dot}`} />
                        {col.title}
                      </span>
                    </Tooltip>
                    <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${col.badge}`}>{items.length}</span>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-3 p-3">
                    {items.length === 0 && (
                      <div className="h-full min-h-[120px] flex items-center justify-center text-[11px] text-slate-400 dark:text-slate-500 italic">No items</div>
                    )}
                    {items.map(item => {
                      const overdue = !!item.dueDate && item.dueDate < todayStr && item.status !== 'Published';
                      const atts = item.attachments?.length || 0;
                      const cmts = item.comments?.length || 0;
                      return (
                        <div
                          key={item.id}
                          onClick={() => setSelectedAgendaIdForReview(item.id)}
                          className={`relative bg-white dark:bg-slate-900 rounded-xl p-3.5 pl-4 shadow-sm ring-1 ring-slate-200 dark:ring-slate-800 hover:shadow-lg hover:ring-indigo-300 dark:hover:ring-indigo-700 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer before:absolute before:left-0 before:top-3 before:bottom-3 before:w-1 before:rounded-full ${col.accent}`}
                        >
                          {/* Where it is in the workflow */}
                          <div className="flex items-center gap-1.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-500 dark:text-indigo-400 truncate">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${col.dot}`} />
                            <span className="truncate">{item.currentStage || col.title}</span>
                          </div>

                          <div className="font-semibold text-[13px] leading-snug text-slate-900 dark:text-slate-100 line-clamp-2 mb-2">{item.title}</div>

                          {/* Sitting in a column its own status does not name. Said
                              plainly on the card, so "Approved" here is never read as
                              "finished" when later stages are still to come. */}
                          {item.status !== col.status && (
                            <div className="mb-2 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 rounded px-1.5 py-1 leading-snug">
                              Your part is done — now with {item.currentStage || 'the next stage'}
                            </div>
                          )}

                          {/* Details */}
                          <div className="flex flex-col gap-1 text-[11px] text-slate-500 dark:text-slate-400 mb-2">
                            <span className="flex items-center gap-1.5 truncate"><UserOutlined className="text-slate-400" /> {item.createdBy || '—'}</span>
                            <span className={`flex items-center gap-1.5 ${overdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}`}>
                              <CalendarOutlined className={`shrink-0 ${overdue ? 'text-rose-500' : 'text-slate-400'}`} />
                              <span className="whitespace-nowrap">
                                {item.dueDate ? (overdue ? `Overdue · ${item.dueDate}` : `Due ${item.dueDate}`) : 'No due date'}
                              </span>
                            </span>
                          </div>

                          {/* Footer indicators */}
                          <div className="flex items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 dark:text-slate-500">
                            {atts > 0 && <span className="flex items-center gap-1"><PaperClipOutlined /> {atts}</span>}
                            {cmts > 0 && <span className="flex items-center gap-1"><MessageOutlined /> {cmts}</span>}
                            {item.templateName && <span className="truncate ml-auto italic">{item.templateName}</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </Col>
            );
          })}
        </Row>
      )}

      {viewMode === 'list' && (
        <Card variant="borderless" className="shadow-sm">
          <ResponsiveTable<AgendaItem>
            columns={tableColumns}
            dataSource={agendaItems}
            rowKey="id"
            pageSize={10}
            scrollX={1100}
            emptyText="No agenda items yet."
            renderCard={(item) => (
              <>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200 break-words min-w-0">{item.title}</span>
                  <Tag color={statusTagColor(item.status)} className="!mr-0 shrink-0">{item.status}</Tag>
                </div>
                <div className="mt-2 space-y-1">
                  <CardField label="Stage"><Tag color="blue" className="!mr-0">{item.currentStage}</Tag></CardField>
                  <CardField label="Due"><span className="whitespace-nowrap">{item.dueDate || '—'}</span></CardField>
                  <CardField label="Template">{item.templateName}</CardField>
                  <CardField label="By">{item.createdBy}</CardField>
                </div>
                <div className="mt-1 -ml-1">{agendaRowActions(item)}</div>
              </>
            )}
          />
        </Card>
      )}

      {viewMode === 'calendar' && (() => {
        const monthLabel = new Date(agendaCalMonth.y, agendaCalMonth.m, 1).toLocaleString('en-US', { month: 'long' });
        const firstWeekday = new Date(agendaCalMonth.y, agendaCalMonth.m, 1).getDay();
        const daysInMonth = new Date(agendaCalMonth.y, agendaCalMonth.m + 1, 0).getDate();
        const shift = (delta: number) => {
          const d = new Date(agendaCalMonth.y, agendaCalMonth.m + delta, 1);
          setAgendaCalMonth({ y: d.getFullYear(), m: d.getMonth() });
        };
        const now = new Date();
        const onThisMonth = agendaCalMonth.y === now.getFullYear() && agendaCalMonth.m === now.getMonth();
        // Group agenda items by their due date (target meeting date).
        const byDate: Record<string, AgendaItem[]> = {};
        agendaItems.forEach(it => {
          const d = String(it.dueDate || '').slice(0, 10);
          if (d) (byDate[d] ||= []).push(it);
        });

        const monthPrefix = `${agendaCalMonth.y}-${String(agendaCalMonth.m + 1).padStart(2, '0')}`;
        const monthCount = Object.entries(byDate)
          .filter(([d]) => d.startsWith(monthPrefix))
          .reduce((n, [, items]) => n + items.length, 0);

        const isOverdue = (dateStr: string, it: AgendaItem) =>
          dateStr < todayStr && it.status !== 'Published';

        const longDate = (dateStr: string) =>
          new Date(`${dateStr}T00:00:00`).toLocaleDateString('en-US', {
            weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
          });

        const openDay = (dateStr: string) => setCalDayOpen(dateStr);
        const openItem = (id: string) => {
          setCalDayOpen(null);
          setSelectedAgendaIdForReview(id);
        };

        // What a day looks like on hover: the whole day at a glance, without
        // having to open it — how many items, in what states, and which ones.
        const dayOverview = (dateStr: string, items: AgendaItem[]) => {
          const counts = items.reduce<Record<string, number>>((acc, it) => {
            acc[it.status] = (acc[it.status] || 0) + 1;
            return acc;
          }, {});
          return (
            <div className="w-64 max-w-[80vw]">
              <div className="font-bold text-xs text-slate-900 dark:text-slate-50">{longDate(dateStr)}</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300 mb-2">
                {items.length} agenda item{items.length === 1 ? '' : 's'} due
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
                {Object.entries(counts).map(([status, n]) => {
                  const m = statusMeta(status);
                  return (
                    <span key={status} className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${m.cls}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />{m.label} {n}
                    </span>
                  );
                })}
              </div>
              <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-1.5">
                {items.slice(0, 4).map(it => (
                  <div key={it.id} className="flex items-start gap-1.5">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 ${statusMeta(it.status).dot}`} />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">{it.title}</div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                        {it.departmentName}
                        {isOverdue(dateStr, it) && <span className="text-rose-600 dark:text-rose-400 font-semibold"> · Overdue</span>}
                      </div>
                    </div>
                  </div>
                ))}
                {items.length > 4 && (
                  <div className="text-[10px] font-medium text-slate-600 dark:text-slate-300">+{items.length - 4} more</div>
                )}
              </div>
              <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                Click the day to open all of them →
              </div>
            </div>
          );
        };
        // The month grid stretches to fill whatever height is left on screen, so the
        // calendar never runs past the fold: rows share the space evenly (1fr each)
        // and each day cell scrolls internally if it holds more items than it can show.
        const weekRows = Math.ceil((firstWeekday + daysInMonth) / 7);
        return (
          <>
          <Card
            variant="borderless"
            className="shadow-sm agenda-calendar-card"
            styles={{ body: { padding: 16, height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 } }}
            style={{ height: 'calc(100vh - 232px)', minHeight: 380 }}
          >
            <div className="flex items-center justify-between gap-2 mb-2 shrink-0 flex-wrap">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 m-0">{monthLabel} {agendaCalMonth.y}</h3>
                {/* Says what changed when the month does — a month with nothing in
                    it is otherwise indistinguishable from a button that did nothing. */}
                <p className="text-[11px] text-slate-600 dark:text-slate-300 m-0">
                  {monthCount > 0
                    ? `${monthCount} agenda item${monthCount === 1 ? '' : 's'} due this month`
                    : `Nothing due in ${monthLabel}`}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Tooltip title="Previous month">
                  <Button size="small" icon={<LeftOutlined />} aria-label="Previous month" onClick={() => shift(-1)} />
                </Tooltip>
                <Button size="small" onClick={() => setAgendaCalMonth({ y: now.getFullYear(), m: now.getMonth() })} disabled={onThisMonth}>
                  Today
                </Button>
                <Tooltip title="Next month">
                  <Button size="small" icon={<RightOutlined />} aria-label="Next month" onClick={() => shift(1)} />
                </Tooltip>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1 shrink-0">
              {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d}>{d}</div>)}
            </div>
            <div
              className="grid grid-cols-7 gap-1 flex-1 min-h-0"
              style={{ gridTemplateRows: `repeat(${weekRows}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: firstWeekday }).map((_, i) => <div key={`pad-${i}`} className="rounded-lg bg-slate-50/50 dark:bg-slate-900/40" />)}
              {Array.from({ length: daysInMonth }, (_, i) => {
                const dayNum = i + 1;
                const dateStr = `${agendaCalMonth.y}-${String(agendaCalMonth.m + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                const dayItems = byDate[dateStr] || [];
                const isToday = dateStr === todayStr;
                const hasItems = dayItems.length > 0;
                const overdueCount = dayItems.filter(it => isOverdue(dateStr, it)).length;

                const cell = (
                  <div
                    key={dayNum}
                    // The whole day opens its list. Days without items stay inert
                    // rather than opening an empty panel.
                    onClick={hasItems ? () => openDay(dateStr) : undefined}
                    className={`min-h-0 overflow-hidden rounded-lg border p-1 flex flex-col gap-0.5 transition-colors ${
                      isToday
                        ? 'border-indigo-400 bg-indigo-50/40 dark:bg-indigo-500/10'
                        : 'border-slate-100 dark:border-slate-800'
                    } ${hasItems ? 'cursor-pointer hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/40 dark:hover:bg-indigo-500/5' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-1 shrink-0 leading-none">
                      {/* A real button so the day is reachable by keyboard; the
                          chips below are buttons too, which is why this is not one
                          big button wrapping them. */}
                      <button
                        type="button"
                        disabled={!hasItems}
                        onClick={e => { e.stopPropagation(); openDay(dateStr); }}
                        aria-label={hasItems ? `Open ${longDate(dateStr)} — ${dayItems.length} items` : longDate(dateStr)}
                        // Near-black rather than the grey this used to be: the date
                        // is the one label every cell has, and it has to be readable
                        // at a glance on a dense grid.
                        className={`text-[11px] font-bold rounded disabled:cursor-default ${
                          isToday ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {dayNum}
                      </button>
                      {hasItems && (
                        <span
                          title={overdueCount ? `${overdueCount} overdue` : undefined}
                          className={`text-[9px] font-bold px-1 rounded-full shrink-0 ${
                            overdueCount
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100'
                          }`}
                        >
                          {dayItems.length}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col gap-0.5 flex-1 min-h-0 overflow-y-auto cal-day-scroll">
                      {dayItems.map(it => {
                        const m = statusMeta(it.status);
                        return (
                          <button
                            key={it.id}
                            // Stops the click reaching the day cell: opening one
                            // item and opening the whole day are different asks.
                            onClick={e => { e.stopPropagation(); openItem(it.id); }}
                            title={`${it.title} — ${m.label}`}
                            className={`text-left text-[10px] leading-tight px-1 py-0.5 rounded shrink-0 truncate font-semibold hover:opacity-80 transition-opacity ${m.cls}`}
                          >
                            <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle ${m.dot}`} />
                            {it.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );

                // Hovering a day with work on it summarises the whole day; an empty
                // day has nothing to say, so it gets no popover at all.
                return hasItems ? (
                  <Popover
                    key={dayNum}
                    content={dayOverview(dateStr, dayItems)}
                    trigger="hover"
                    mouseEnterDelay={0.2}
                    placement="top"
                  >
                    {cell}
                  </Popover>
                ) : cell;
              })}
            </div>
            {/* Legend */}
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-700 dark:text-slate-200 shrink-0">
              {['Draft', 'Under Review', 'Approved', 'Rejected', 'Published'].map(s => {
                const m = statusMeta(s);
                return <span key={s} className="inline-flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${m.dot}`} />{m.label}</span>;
              })}
              <span className="ml-auto font-normal text-slate-600 dark:text-slate-400">Hover a day for a summary · click it to open</span>
            </div>
          </Card>

          {/* The day itself, in full. A hover gives the gist; this is where the
              whole list lives, with enough of each item to decide which to open. */}
          <Drawer
            open={!!calDayOpen}
            onClose={() => setCalDayOpen(null)}
            placement="right"
            width={440}
            title={calDayOpen ? longDate(calDayOpen) : ''}
            styles={{ body: { padding: 16 } }}
          >
            {(() => {
              const dayItems = calDayOpen ? byDate[calDayOpen] || [] : [];
              if (!dayItems.length) {
                return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing due on this day" />;
              }
              return (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    {dayItems.length} agenda item{dayItems.length === 1 ? '' : 's'} due
                  </div>
                  {dayItems.map(it => {
                    const overdue = !!calDayOpen && isOverdue(calDayOpen, it);
                    return (
                      <button
                        key={it.id}
                        onClick={() => openItem(it.id)}
                        className={`w-full text-left rounded-xl border p-3 transition-all hover:-translate-y-px hover:shadow-sm ${
                          overdue
                            ? 'border-rose-200 dark:border-rose-500/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-sm text-slate-800 dark:text-slate-100 leading-snug break-words min-w-0">
                            {it.title}
                          </span>
                          <span className="shrink-0"><StatusBadge status={it.status} /></span>
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1 min-w-0">
                            <TeamOutlined className="shrink-0" /><span className="truncate">{it.departmentName}</span>
                          </span>
                          {it.createdBy && (
                            <span className="inline-flex items-center gap-1 min-w-0">
                              <UserOutlined className="shrink-0" /><span className="truncate">{it.createdBy}</span>
                            </span>
                          )}
                          {it.currentStage && (
                            <span className="inline-flex items-center gap-1 min-w-0">
                              <BranchesOutlined className="shrink-0" /><span className="truncate">{it.currentStage}</span>
                            </span>
                          )}
                          {overdue && <span className="font-semibold text-rose-600 dark:text-rose-400">Overdue</span>}
                        </div>
                        <div className="mt-2 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          Open agenda →
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </Drawer>
          </>
        );
      })()}
    </div>
  );
};
