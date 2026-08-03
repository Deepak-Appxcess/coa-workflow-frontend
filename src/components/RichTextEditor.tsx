"use client";

import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import { Button, Tooltip, Space } from 'antd';
import {
  BoldOutlined,
  ItalicOutlined,
  UnderlineOutlined,
  StrikethroughOutlined,
  OrderedListOutlined,
  UnorderedListOutlined,
  AlignLeftOutlined,
  AlignCenterOutlined,
  AlignRightOutlined,
  LinkOutlined,
  DisconnectOutlined,
  UndoOutlined,
  RedoOutlined,
  ClearOutlined,
} from '@ant-design/icons';

interface Props {
  value: string;
  onChange: (html: string) => void;
  css?: string;
}

const scopeCss = (css: string, scope: string): string => {
  if (!css) return '';
  return css.replace(/([^{}]+)\{([^{}]*)\}/g, (match, sel: string, body: string) => {
    if (sel.trim().startsWith('@')) return match;
    const scoped = sel
      .split(',')
      .map(s => {
        const t = s.trim();
        if (!t) return t;
        if (/^(body|html)\b/i.test(t)) return scope;
        return `${scope} ${t}`;
      })
      .join(', ');
    return `${scoped} { ${body} }`;
  });
};

/**
 * WYSIWYG editor built on Tiptap/ProseMirror.
 *
 * ─── Why we avoid ALL @tiptap/react hooks ────────────────────────────────────
 *
 * Tiptap v3 (@tiptap/react ^3.27) + React 19:
 *
 *   • useEditor()     — runs editor.setOptions() after every parent render,
 *                       which dispatches ProseMirror transactions (docChanged=true),
 *                       feeding a setSections → re-render → setOptions → transaction
 *                       → setSections loop until React throws "Maximum update depth".
 *
 *   • EditorContent   — uses useEditorState / useSyncExternalStore internally.
 *                       Even a trivial local forceUpdate() re-render causes those
 *                       hooks to fire, emit a Tiptap transaction, and loop again.
 *
 * Fix: create the editor ONCE with `new Editor()` in useEffect([]) and mount the
 * raw ProseMirror DOM node (editor.view.dom) manually into a plain <div ref>.
 * No @tiptap/react hooks involved → re-renders NEVER touch Tiptap → no loop.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export const RichTextEditor: React.FC<Props> = ({ value, onChange, css }) => {
  // Always call the latest onChange without it becoming a hook dependency.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Seed content once — the editor is uncontrolled after mount.
  // To load different content, callers must remount via a `key` prop.
  const [initialContent] = useState(() => value || '');

  // Last HTML forwarded upward — prevents duplicate / echo emissions.
  const lastEmittedRef = useRef<string>('');

  // Pending animation frame for debouncing transactions
  const frameRef = useRef<number | null>(null);
  const pendingHtmlRef = useRef<string | null>(null);

  // The live Tiptap Editor instance, created once below.
  const [editor, setEditor] = useState<any>(null);

  // Triggers toolbar re-renders (isActive, can().undo, etc.) without
  // going through setSections or touching Tiptap from the React side.
  const [, forceUpdate] = useReducer((n: number) => n + 1, 0);

  // The div into which we manually append editor.view.dom.
  const containerRef = useRef<HTMLDivElement>(null);

  // Keep a ref to css so the useEffect below can read the initial value
  // without needing css as a dependency (css is always DEFAULT_PREVIEW_CSS,
  // a module-level constant — it never changes at runtime).
  const cssRef = useRef(css);

  // ── EFFECT 1: create the editor exactly once ─────────────────────────────
  // Empty deps array → runs on mount, never again on re-renders.
  // Parent re-renders (from setSections) do NOT re-run this effect,
  // so Tiptap never receives a new setOptions / setContent call.
  useEffect(() => {
    // ── CRITICAL: create fresh extension instances here, NOT from useMemo ──
    // React 19 Strict Mode runs useEffect twice (mount→cleanup→remount).
    // If extensions came from useMemo([]), the second run reuses the same
    // plugin instances that the first editor already consumed, causing:
    //   "Adding different instances of a keyed plugin (plugin$)"
    // Creating them inside the effect guarantees each run gets brand-new
    // plugin objects that ProseMirror has never seen before.
    const freshExtensions = [
      StarterKit.configure({ link: { openOnClick: false, autolink: false } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Underline.configure({}),
    ];
    const freshEditorProps = {
      attributes: {
        class: cssRef.current
          ? 'tpl-visual-surface max-w-none min-h-[300px] focus:outline-none px-4 py-3'
          : 'prose dark:prose-invert max-w-none min-h-[300px] focus:outline-none px-3 py-2 text-sm',
      },
    };

    const e = new Editor({
      extensions: freshExtensions,
      content: initialContent,
      editorProps: freshEditorProps,
      parseOptions: { preserveWhitespace: 'full' },
    });

    // Seed with Tiptap's own normalised HTML so the normalisation pass
    // fired during construction never looks like a user change.
    lastEmittedRef.current = e.getHTML();

    let toolbarRenderQueued = false;
    let rafId: number | null = null;
    let disposed = false;

    const handleTransaction = ({ transaction }: { transaction: any }) => {
      // Refresh the toolbar ONLY on real doc/selection changes. Pure view/meta
      // transactions (docChanged=false, selectionSet=false) — which the toolbar
      // forceUpdate re-render can itself provoke — must NOT queue another render,
      // or the two feed each other into a "Maximum update depth" loop.
      if ((transaction.docChanged || transaction.selectionSet) && !toolbarRenderQueued) {
        toolbarRenderQueued = true;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          toolbarRenderQueued = false;
          if (!disposed) forceUpdate();
        });
      }

      if (!transaction.docChanged) return;

      const newHtml = e.getHTML();
      if (newHtml !== lastEmittedRef.current) {
        lastEmittedRef.current = newHtml;
        // Defer React state updates to avoid "Maximum update depth exceeded"
        // if Tiptap emits transactions synchronously during React's render phase.
        setTimeout(() => {
          if (!disposed) onChangeRef.current(newHtml);
        }, 0);
      }
    };

    e.on('transaction', handleTransaction);
    setEditor(e);

    return () => {
      disposed = true;
      if (rafId != null) cancelAnimationFrame(rafId);
      e.off('transaction', handleTransaction);
      e.destroy();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally empty — see explanation above

  // ── EFFECT 2: mount the ProseMirror DOM node ──────────────────────────────
  // Runs once when the editor instance becomes available.
  // We bypass EditorContent entirely — no @tiptap/react hooks in the
  // rendering path means forceUpdate() re-renders are loop-free.
  useEffect(() => {
    if (!editor || !containerRef.current) return;
    const container = containerRef.current;
    const dom = editor.view.dom as HTMLElement;
    container.appendChild(dom);
    return () => {
      if (dom.parentNode === container) container.removeChild(dom);
    };
  }, [editor]);

  // ─────────────────────────────────────────────────────────────────────────

  if (!editor) {
    // One-frame placeholder while the editor initialises client-side.
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 min-h-[360px] animate-pulse" />
    );
  }

  const btn = (
    key: string,
    title: string,
    icon: React.ReactNode,
    onClick: () => void,
    active?: boolean,
    disabled?: boolean,
  ) => (
    <Tooltip title={title} key={key}>
      <Button
        size="small"
        type={active ? 'primary' : 'text'}
        icon={icon}
        disabled={disabled}
        onClick={onClick}
        className="nodrag"
      />
    </Tooltip>
  );

  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link URL', prev || 'https://');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
      {/* Toolbar — re-renders via forceUpdate; reads editor state directly */}
      <div className="flex flex-wrap items-center gap-1 px-2 py-1.5 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
        {btn('bold', 'Bold', <BoldOutlined />, () => editor.chain().focus().toggleBold().run(), editor.isActive('bold'))}
        {btn('italic', 'Italic', <ItalicOutlined />, () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic'))}
        {btn('underline', 'Underline', <UnderlineOutlined />, () => editor.chain().focus().toggleUnderline().run(), editor.isActive('underline'))}
        {btn('strike', 'Strikethrough', <StrikethroughOutlined />, () => editor.chain().focus().toggleStrike().run(), editor.isActive('strike'))}
        <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1" />
        {([1, 2, 3] as const).map(level =>
          btn(
            `h${level}`,
            `Heading ${level}`,
            <span className="text-[11px] font-bold">H{level}</span>,
            () => editor.chain().focus().toggleHeading({ level }).run(),
            editor.isActive('heading', { level }),
          ),
        )}
        {btn('p', 'Paragraph', <span className="text-[11px] font-semibold">¶</span>, () => editor.chain().focus().setParagraph().run(), editor.isActive('paragraph'))}
        <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1" />
        {btn('left', 'Align left', <AlignLeftOutlined />, () => editor.chain().focus().setTextAlign('left').run(), editor.isActive({ textAlign: 'left' }))}
        {btn('center', 'Align center', <AlignCenterOutlined />, () => editor.chain().focus().setTextAlign('center').run(), editor.isActive({ textAlign: 'center' }))}
        {btn('right', 'Align right', <AlignRightOutlined />, () => editor.chain().focus().setTextAlign('right').run(), editor.isActive({ textAlign: 'right' }))}
        <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1" />
        {btn('ul', 'Bullet list', <UnorderedListOutlined />, () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList'))}
        {btn('ol', 'Numbered list', <OrderedListOutlined />, () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList'))}
        <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1" />
        {btn('link', 'Add link', <LinkOutlined />, setLink, editor.isActive('link'))}
        {btn('unlink', 'Remove link', <DisconnectOutlined />, () => editor.chain().focus().unsetLink().run(), false, !editor.isActive('link'))}
        <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1" />
        {btn('clear', 'Clear formatting', <ClearOutlined />, () => editor.chain().focus().unsetAllMarks().clearNodes().run())}
        <span className="flex-1" />
        <Space size={0}>
          {btn('undo', 'Undo', <UndoOutlined />, () => editor.chain().focus().undo().run(), false, !editor.can().undo())}
          {btn('redo', 'Redo', <RedoOutlined />, () => editor.chain().focus().redo().run(), false, !editor.can().redo())}
        </Space>
      </div>

      {css && (
        // The template CSS is written for white paper (dark text). Force the
        // editing surface to a white "page" so the content stays readable in the
        // app's dark theme. Also restore block-level formatting (headings, lists,
        // links, blockquote) that Tailwind's Preflight reset strips — otherwise
        // those toolbar actions have no visible effect inside the editor even
        // though they show in the preview. The template's own styles layer on top.
        <style>{`.tpl-visual-surface{background:#ffffff;color:#222;}
.tpl-visual-surface h1{font-size:2em;font-weight:700;margin:.67em 0;line-height:1.2;}
.tpl-visual-surface h2{font-size:1.5em;font-weight:700;margin:.75em 0;line-height:1.25;}
.tpl-visual-surface h3{font-size:1.17em;font-weight:700;margin:.83em 0;line-height:1.3;}
.tpl-visual-surface p{margin:.4em 0;}
.tpl-visual-surface ul{list-style:disc;margin:.5em 0;padding-left:1.6em;}
.tpl-visual-surface ol{list-style:decimal;margin:.5em 0;padding-left:1.6em;}
.tpl-visual-surface li{margin:.2em 0;}
.tpl-visual-surface a{color:#0b57d0;text-decoration:underline;}
.tpl-visual-surface blockquote{border-left:3px solid #cbd5e1;padding-left:1em;margin:.5em 0;color:#475569;}
${scopeCss(css, '.tpl-visual-surface')}`}</style>
      )}

      {/*
        Plain div — no @tiptap/react children.
        editor.view.dom is appended here by Effect 2.
        React never renders children into this div, so it never
        interferes with the manually-mounted ProseMirror DOM.
      */}
      <div ref={containerRef} className={`max-h-[460px] overflow-y-auto ${css ? 'bg-white' : 'bg-white dark:bg-slate-900'}`} />
    </div>
  );
};
