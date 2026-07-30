// Shared "full document" renderer for agenda items. Produces a complete HTML
// document (with the LRGVDC logo header, the template layout or a default layout,
// content and attachments) suitable for an iframe preview / print-to-PDF — so a
// reader sees the whole agenda A–Z, not just the content block.
import { Attachment } from '../data/mockData';

export interface DocAgenda {
  title: string;
  content?: string;
  dueDate?: string;
  departmentName?: string;
  attachments?: { name: string; downloadUrl?: string; kind?: string }[];
}

const escapeHtml = (s: string): string =>
  (s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

// A section-built template stores its sections as a base64 block inside html_layout.
export interface TemplateSection {
  id: string;
  kind?: 'section' | 'header';
  title: string;
  body: string;
  numbered: boolean;
  running?: boolean;
}

export function parseTemplateSections(html?: string | null): TemplateSection[] | null {
  if (!html) return null;
  const m = html.match(/<!--SECTIONS:([A-Za-z0-9+/=]*)-->/);
  if (!m) return null;
  try {
    const json = decodeURIComponent(escape(atob(m[1])));
    const arr = JSON.parse(json);
    if (Array.isArray(arr)) return arr as TemplateSection[];
  } catch { /* not a valid section layout */ }
  return null;
}

// Branded logo header shown at the top of the rendered document.
const LOGO_HEADER = `
  <div style="text-align:center; padding:10px 0 14px; border-bottom:3px solid #fc6520; margin-bottom:18px;">
    <img src="/label.png" alt="LRGVDC" style="height:46px; object-fit:contain; display:inline-block;" />
  </div>
`;

const DOC_CSS = `
  body { font-family: "Times New Roman", Times, serif; font-size: 14px; padding: 28px 32px; color: #222; line-height: 1.5; max-width: 900px; margin: 0 auto; background:#fff; }
  h1.bigRed { font-size: 18pt; color: #fc6520; margin: 0; }
  .doc-title { font-size: 20pt; margin: 4px 0 2px; color:#0f172a; }
  .doc-meta { color:#64748b; font-size: 11pt; margin-bottom: 18px; }
  .doc-sec { color:#fc6520; border-bottom:1px solid #e2e8f0; padding-bottom:4px; margin-top:24px; }
  .doc-atts a { color:#0b179d; }
  .nameH { color: #fc6520; text-decoration: underline; display: block; font-weight: bold; margin-top: 5px; }
  .red { color: #fc6520; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; }
  img { max-width: 100%; }
`;

// Compile a Smarty-style template layout against an agenda item.
export function parseSmartyHtml(layout: string, agenda: DocAgenda): string {
  let cleanLayout = layout.replace(/\{\*\*\*[\s\S]*?\*\*\*\}/g, '');
  cleanLayout = cleanLayout.replace(/\{\/?literal\}/g, '');

  const extractBlock = (startTagRegex: RegExp, endTagRegex: RegExp): string => {
    const startMatch = cleanLayout.match(startTagRegex);
    if (!startMatch || startMatch.index === undefined) return '';
    const startIndex = startMatch.index + startMatch[0].length;
    const subStr = cleanLayout.substring(startIndex);
    const endMatch = subStr.match(endTagRegex);
    if (!endMatch || endMatch.index === undefined) return subStr;
    return subStr.substring(0, endMatch.index);
  };

  const headerHtml = extractBlock(/\{if\s+\$ShowHeader\}/, /\{elseif|\{else|\{\/if\}/);
  const nonOrderedHtml = extractBlock(/\{elseif\s+\$CurrentItem\.Type\s*==\s*"Agenda"\s*&&\s*\$CurrentItem\.IsOrderedAgenda\s*==\s*"0"\}/, /\{elseif|\{else|\{\/if\}/);
  const orderedHtml = extractBlock(/\{elseif\s+\$CurrentItem\.Type\s*==\s*"Agenda"\}/, /\{elseif|\{else|\{\/if\}/);
  const documentHtml = extractBlock(/\{elseif\s+\$CurrentItem\.Type\s*==\s*"Document"\}/, /\{elseif|\{else|\{\/if\}/);
  const footerHtml = extractBlock(/\{elseif\s+\$ShowFooter\}/, /\{elseif|\{else|\{\/if\}/);

  const replacePlaceholders = (html: string, vars: Record<string, string>): string => {
    let output = html;
    for (const [key, val] of Object.entries(vars)) {
      const regex = new RegExp(`\\{\\$${key.replace(/\./g, '\\.')}\\s*(?:\\|[^}]*)?\\}`, 'g');
      output = output.replace(regex, val);
    }
    return output;
  };

  // Use the agenda's meeting date (dueDate) for the header, falling back to today.
  // Parse "YYYY-MM-DD" as a LOCAL date so it doesn't shift a day across timezones.
  let dateObj = new Date();
  if (agenda.dueDate) {
    const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(agenda.dueDate);
    const parsed = ymd ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) : new Date(agenda.dueDate);
    if (!isNaN(parsed.getTime())) dateObj = parsed;
  }
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dateVars = {
    AgendaTitle: agenda.title,
    MonthName: months[dateObj.getMonth()],
    Day: String(dateObj.getDate()).padStart(2, '0'),
    Year: String(dateObj.getFullYear()),
    Description: agenda.departmentName || 'General Municipal Board',
  };

  let compiledHtml = '';

  // Header — fall back to the LRGVDC logo header when the template has none.
  compiledHtml += headerHtml ? replacePlaceholders(headerHtml, dateVars) : LOGO_HEADER;

  const agendaVars = {
    'CurrentItem.itemnumber': '1.0',
    'CurrentItem.linkedtitle': `${agenda.title}<br/><br/>${agenda.content || ''}`,
  };
  // Only use an extracted block if it actually carries the content placeholder —
  // these templates nest {if} blocks, so naive extraction can truncate before the
  // title/content. Otherwise inject a clean, guaranteed agenda body.
  const agendaBlock =
    orderedHtml && orderedHtml.includes('linkedtitle') ? orderedHtml
    : nonOrderedHtml && nonOrderedHtml.includes('linkedtitle') ? nonOrderedHtml
    : '';
  if (agendaBlock) {
    compiledHtml += replacePlaceholders(agendaBlock, agendaVars);
  } else {
    compiledHtml += `<div style="clear:both; padding:18px 0;">
      <h2 class="bigRed" style="color:#fc6520; font-size:18pt; margin:0 0 10px;">${escapeHtml(agenda.title)}</h2>
      <div>${agenda.content || ''}</div>
    </div>`;
  }

  if (agenda.attachments && agenda.attachments.length > 0) {
    agenda.attachments.forEach(att => {
      if (documentHtml) {
        compiledHtml += replacePlaceholders(documentHtml, {
          'CurrentItem.LinkedName': `<a href="${att.downloadUrl || '#'}" target="_blank" style="color:#0b179d; font-weight:bold; text-decoration:underline;">${escapeHtml(att.name)}</a>`,
        });
      } else {
        compiledHtml += `<div style="padding-left: 20px; font-size: 13px; margin-bottom: 5px;">Attachment: <a href="${att.downloadUrl || '#'}" target="_blank">${escapeHtml(att.name)}</a></div>`;
      }
    });
  }

  if (footerHtml) compiledHtml += replacePlaceholders(footerHtml, dateVars);

  // Remove any Smarty directives the template left behind ({assign}, {if},
  // {literal}, unresolved {$vars}, {* comments *}) so they don't print literally.
  compiledHtml = compiledHtml
    .replace(/\{\*[\s\S]*?\*\}/g, '')
    .replace(/\{assign[^}]*\}/gi, '')
    .replace(/\{\/?literal\}/gi, '')
    .replace(/\{\/?if[^}]*\}/gi, '')
    .replace(/\{elseif[^}]*\}/gi, '')
    .replace(/\{else\}/gi, '')
    .replace(/\{\$[^}]*\}/g, '')
    // Use the bundled Adelanto logo instead of the external Granicus asset.
    .replace(/(?:https?:)?\/\/webcontent\.granicusops\.com\/content\/[^"'\s)]*logo\.png/gi, '/label.png');

  if (!compiledHtml.includes('<body')) {
    compiledHtml = `<!doctype html><html><head><meta charset="utf-8"/><style>${DOC_CSS}</style></head><body>${compiledHtml}</body></html>`;
  }
  return compiledHtml;
}

// --- Section-based agenda document (looks like the Adelanto PDF) ------------
const SECTION_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function sectionDateVars(agenda: DocAgenda): Record<string, string> {
  let d = new Date();
  if (agenda.dueDate) {
    const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(agenda.dueDate);
    const parsed = ymd ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])) : new Date(agenda.dueDate);
    if (!isNaN(parsed.getTime())) d = parsed;
  }
  return {
    Title: 'Agenda',
    AgendaTitle: agenda.title || 'REGULAR MEETING OF THE ADELANTO CITY COUNCIL',
    MonthName: SECTION_MONTHS[d.getMonth()],
    Day: String(d.getDate()).padStart(2, '0'),
    Year: String(d.getFullYear()),
    Description: agenda.departmentName || 'Adelanto City Council',
  };
}

function replaceVars(html: string, vars: Record<string, string>): string {
  let out = html;
  for (const [k, v] of Object.entries(vars)) out = out.replace(new RegExp(`\\{\\$${k}\\s*(?:\\|[^}]*)?\\}`, 'g'), v);
  return out;
}

function stripLeftovers(html: string): string {
  return html
    .replace(/\{\*\*\*[\s\S]*?\*\*\*\}/g, '').replace(/\{\*[\s\S]*?\*\}/g, '')
    .replace(/\{assign[^}]*\}/gi, '').replace(/\{\/?literal\}/gi, '')
    .replace(/\{\/?if[^}]*\}/gi, '').replace(/\{elseif[^}]*\}/gi, '').replace(/\{else\}/gi, '')
    .replace(/\{\$[^}]*\}/g, '')
    .replace(/(?:https?:)?\/\/webcontent\.granicusops\.com\/content\/[^"'\s)]*logo\.png/gi, '/label.png');
}

// Split out <style> chrome and unwrap html/head/body so a fragment can embed.
function stripChromeDoc(html: string): { css: string; body: string } {
  let css = '';
  const body = (html || '')
    .replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_m, c: string) => { css += c + '\n'; return ''; })
    .replace(/<head[\s\S]*?<\/head>/gi, '').replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\/?html[^>]*>/gi, '').replace(/<\/?body[^>]*>/gi, '').trim();
  return { css: css.trim(), body };
}

// Render a header block: the $ShowHeader portion of a Granicus template (logo +
// names) with placeholders filled, or plain HTML.
function renderHeaderFragment(raw: string, vars: Record<string, string>): { css: string; body: string } {
  let clean = (raw || '').replace(/\{\*\*\*[\s\S]*?\*\*\*\}/g, '').replace(/\{\/?literal\}/g, '');
  const startM = clean.match(/\{if\s+\$ShowHeader\}/);
  if (startM && startM.index !== undefined) {
    const rest = clean.substring(startM.index + startM[0].length);
    const endM = rest.match(/\{elseif|\{else\}|\{\/if\}/);
    clean = endM && endM.index !== undefined ? rest.substring(0, endM.index) : rest;
  }
  return stripChromeDoc(stripLeftovers(replaceVars(clean, vars)));
}

const SECTION_DOC_CSS = `
  body{font-family:"Times New Roman",Times,serif;font-size:14px;color:#222;margin:0;padding:0;background:#fff;}
  .ag-page{position:relative;padding:2px 44px 10px;box-sizing:border-box;}
  /* Page header (orange meeting name + date): shown once at the top, on the first page only. */
  .ag-run{color:#fc6520;font-weight:bold;font-size:12px;line-height:1.3;text-align:left;padding:0 44px;margin-bottom:8px;}
  .ag-bar{text-align:center;font-weight:bold;color:#fff;background-color:cornflowerblue;border:4px double blue;padding:6px;margin:18px 0 12px;text-transform:uppercase;page-break-inside:avoid;}
  .ag-body{padding:2px 6px;}
  .ag-body ul,.ag-body ol{margin:6px 0 6px 24px;}
  .ag-foot{border-top:2px solid #000;margin-top:28px;padding-top:6px;text-align:center;color:#c00000;font-size:11px;}
  /* Keep multi-column header tables laid out (the PDF engine collapses columns otherwise). */
  .ag-page table{table-layout:fixed;width:100%;border-collapse:collapse;}
  .ag-page td{vertical-align:top;word-wrap:break-word;overflow-wrap:break-word;}
  img{max-width:100%;}
  /* Continuous flow — sections break only when a page fills, not one per section.
     The running meeting label sits in normal flow at the top, so it appears on the
     FIRST page only and does not repeat on later pages. */
  @media print{
    @page{ margin: 0.5in 0; }
  }
`;

const PAGE_FOOTER = `<div class="ag-foot">11600 Air Expressway • Adelanto, CA 92301 • (760) 246-2300 • www.ci.adelanto.ca.us</div>`;

// Render a section-built template as a full agenda document (Adelanto PDF style).
export function buildSectionAgendaDocument(agenda: DocAgenda, sections: TemplateSection[]): string {
  const vars = sectionDateVars(agenda);
  let collectedCss = '';
  let letter = 0;

  const runningBlock = sections.find(s => s.kind === 'header' && s.running);
  const runFrag = renderHeaderFragment((runningBlock && runningBlock.body) || `<div style="color:#fc6520;font-weight:bold;">REGULAR MEETING<br/>{$MonthName} {$Day}, {$Year}</div>`, vars);
  if (runFrag.css) collectedCss += runFrag.css;
  const runLabel = `<div class="ag-run">${runFrag.body}</div>`;

  const hasHeaderPage = sections.some(s => s.kind === 'header' && s !== runningBlock);
  const pages: string[] = [];

  // If no explicit header block, lead with the branded logo header page.
  if (!hasHeaderPage) {
    pages.push(`<div class="ag-page">${LOGO_HEADER}<h2 style="text-align:center;color:#fc6520;">${escapeHtml(vars.AgendaTitle)}</h2><div style="text-align:center;">${vars.MonthName} ${vars.Day}, ${vars.Year}</div>${PAGE_FOOTER}</div>`);
  }

  sections.filter(s => s !== runningBlock).forEach(s => {
    if (s.kind === 'header') {
      const { css, body } = renderHeaderFragment(s.body || '', vars);
      if (css) collectedCss += css;
      pages.push(`<div class="ag-page">${body}${PAGE_FOOTER}</div>`);
      return;
    }
    const prefix = s.numbered ? `${String.fromCharCode(65 + letter++)}.  ` : '';
    const bar = `<div class="ag-bar">${prefix}${escapeHtml(s.title || 'Untitled Section')}</div>`;
    const body = s.body ? `<div class="ag-body">${s.body}</div>` : '';
    pages.push(`<div class="ag-page">${bar}${body}${PAGE_FOOTER}</div>`);
  });

  // The running meeting label is rendered once at the top of the document, so it
  // appears on the first page only (normal flow — no longer fixed/repeated).
  return `<!doctype html><html><head><meta charset="utf-8"/><style>${SECTION_DOC_CSS}${collectedCss}</style></head><body>${runLabel}${pages.join('\n')}</body></html>`;
}

// Build the full readable document for an agenda. Uses the template layout when
// present, otherwise a clean default document (logo + title + content + attachments).
export function buildAgendaDocument(agenda: DocAgenda, htmlLayout?: string | null): string {
  const sections = parseTemplateSections(htmlLayout);
  if (sections && sections.length) {
    return buildSectionAgendaDocument(agenda, sections);
  }
  if (htmlLayout && htmlLayout.trim()) {
    return parseSmartyHtml(htmlLayout, agenda);
  }
  const atts = (agenda.attachments || [])
    .map(a => `<li><a href="${a.downloadUrl || '#'}" target="_blank">${escapeHtml(a.name)}</a></li>`)
    .join('');
  const meta = [escapeHtml(agenda.departmentName || ''), agenda.dueDate ? `Due ${escapeHtml(agenda.dueDate)}` : '']
    .filter(Boolean)
    .join(' · ');
  return `<!doctype html><html><head><meta charset="utf-8"/><style>${DOC_CSS}</style></head>
  <body>
    ${LOGO_HEADER}
    <h1 class="doc-title">${escapeHtml(agenda.title)}</h1>
    <div class="doc-meta">${meta}</div>
    <div class="doc-content">${agenda.content || '<p>No content.</p>'}</div>
    ${/* h2, not h3: the only other heading here is the h1 title, so an h3 skips a level (WCAG 1.3.1). */ ''}
    ${atts ? `<h2 class="doc-sec">Attachments</h2><ul class="doc-atts">${atts}</ul>` : ''}
  </body></html>`;
}

// --- ADA / WCAG 2.1 AA accessible export ------------------------------------
// The "HTML (ADA)" download must produce a genuinely accessible standalone
// document, not just a raw content fragment. This wraps a rendered agenda into a
// conformant page: a real <html lang>, <title>, viewport, semantic landmarks
// (header/main), a skip link, visible keyboard focus, and — crucially — brand
// colors nudged to meet the 4.5:1 contrast minimum for normal text.

// BCP-47 language codes for the languages the app can translate agendas into.
const ADA_LANG_CODES: Record<string, string> = {
  Original: 'en', EN: 'en', ES: 'es', FR: 'fr', ZH: 'zh',
};

// Brand orange (#fc6520) is ~2.9:1 on white and fails WCAG AA; cornflowerblue
// bars with white text fail too. Swap them for accessible equivalents. We string-
// replace because these colors live in inline style="" attributes, which win over
// any stylesheet rule we could add.
function fixContrastColors(html: string): string {
  return html
    // Accessible orange: #b23c00 is ~5.9:1 on white (passes AA for normal text).
    .replace(/#fc6520/gi, '#b23c00')
    // Accessible blue for the agenda bars: white text on #2f4f9e is ~7.4:1.
    .replace(/cornflowerblue/gi, '#2f4f9e')
    .replace(/border:\s*4px double blue/gi, 'border:4px double #1e3a8a');
}

// Every <img> needs an alt attribute. Where one is missing we mark the image
// decorative (alt="") so screen readers skip it rather than announcing the URL.
function ensureImageAlt(html: string): string {
  return html.replace(/<img\b(?![^>]*\balt\s*=)([^>]*?)(\/?)>/gi, '<img$1 alt=""$2>');
}

// WCAG 1.3.1 (Info & Relationships): the section bars are styled <div>s, so a
// screen-reader user has no way to navigate the agenda. Promote them to real <h2>
// headings while keeping the .ag-bar styling. The bar body is plain text (a letter
// prefix + escaped title), so a non-greedy match to the next </div> is safe.
function promoteSectionHeadings(html: string): string {
  return html.replace(/<div class="ag-bar">([\s\S]*?)<\/div>/gi, '<h2 class="ag-bar">$1</h2>');
}

// WCAG 1.3.1: layout tables must not expose a data-table structure to AT. Mark any
// table that has no header cells / caption as presentational.
function markLayoutTables(html: string): string {
  return html.replace(/<table\b(?![^>]*\brole\s*=)([^>]*)>/gi, (m, attrs, offset: number, full: string) => {
    // Peek at the table's own markup: if it declares <th> or <caption> treat it as
    // a real data table and leave it alone.
    const rest = full.slice(offset, offset + 4000);
    if (/<th[\s>]|<caption[\s>]/i.test(rest)) return m;
    return `<table role="presentation"${attrs}>`;
  });
}

// The address footer is repeated once per page. A screen reader would read the full
// address on every one. Hide the visual repeats from AT (they still print).
function hideRepeatedFooters(html: string): string {
  return html
    .replace(/<div class="ag-foot"(?![^>]*aria-hidden)/gi, '<div class="ag-foot" aria-hidden="true"')
    .replace(/<div class="ag-run"(?![^>]*aria-hidden)/gi, '<div class="ag-run" aria-hidden="true"');
}

// Runs of underscores used as fill-in lines are announced character-by-character.
// Hide them from AT (they remain visible/printable for a pen).
function hideFillLines(html: string): string {
  return html.replace(/_{4,}/g, m => `<span aria-hidden="true">${m}</span>`);
}

// WCAG legibility: bump sub-legible inline/CSS type up to a readable floor.
function bumpTinyFonts(html: string): string {
  return html
    .replace(/font-size\s*:\s*([0-9.]+)pt/gi, (m, n) => (parseFloat(n) < 11 ? 'font-size:11pt' : m))
    .replace(/font-size\s*:\s*([0-9.]+)px/gi, (m, n) => (parseFloat(n) < 12 ? 'font-size:12px' : m));
}

// Root-relative asset URLs (e.g. src="/label.png") 404 in a downloaded file, an
// HTML→PDF engine, or a blob-URL preview. Rewrite them to absolute URLs against the
// current origin so the logo and images resolve everywhere.
function absolutizeAssetUrls(html: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (!origin) return html;
  return html
    .replace(/(<img[^>]*\bsrc=")\/(?!\/)/gi, `$1${origin}/`)
    .replace(/(\bhref=")\/(?!\/)/gi, `$1${origin}/`);
}

// Stylesheet layered on top of the document's own CSS to guarantee the baseline
// accessibility affordances (readable base size, focus rings, reduced motion).
const ADA_OVERRIDE_CSS = `
  :root { color-scheme: light; }
  html { font-size: 100%; }
  body { color: #1a1a1a; }
  a { color: #0b3ea8; text-decoration: underline; }
  a:hover, a:focus { color: #082a75; }
  :focus-visible { outline: 3px solid #0b3ea8; outline-offset: 2px; }
  /* Visually-hidden skip link that becomes visible on keyboard focus. */
  .ada-skip { position: absolute; left: -9999px; top: 0; background: #082a75; color: #fff;
    padding: 10px 16px; border-radius: 0 0 6px 0; z-index: 1000; text-decoration: underline; }
  .ada-skip:focus { left: 0; }
  main:focus { outline: none; }
  @media (prefers-reduced-motion: reduce) {
    * { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }
  }
  @media print { .ada-skip { display: none; } }
`;

// Pull the readable markup out of a transcript document (its <main>, else its
// <body>), dropping any <style> block — this page supplies its own.
function transcriptBody(html: string): string {
  const match = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i)
             || html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return (match ? match[1] : html).replace(/<style[\s\S]*?<\/style>/gi, '');
}

// Shift every heading down `delta` levels (clamped at h6) so a fragment slotted
// under a section heading keeps a valid outline instead of restarting at h1.
function shiftHeadings(html: string, delta: number): string {
  if (delta <= 0) return html;
  return html.replace(/<(\/?)h([1-6])([^>]*)>/gi,
    (_m, closing: string, lvl: string, rest: string) => `<${closing}h${Math.min(6, Number(lvl) + delta)}${rest}>`);
}

// Renumber a fragment's headings so its shallowest level lands on `top`.
function normalizeHeadings(html: string, top: number): string {
  const levels = Array.from(html.matchAll(/<h([1-6])[\s>]/gi)).map(m => Number(m[1]));
  if (!levels.length) return html;
  return shiftHeadings(html, Math.max(0, top - Math.min(...levels)));
}

// Clamp each heading to at most one level deeper than the previous one. Source
// documents often open with a small-type kicker above the title, so a recovered
// outline can jump h2 -> h5; a screen reader announces that as missing levels
// and heading navigation goes hollow (WCAG 1.3.1). Levels only move toward the
// root, so nothing is promoted out of the section that contains it.
function enforceHeadingFlow(html: string): string {
  const stack: number[] = [];
  let prev = 0;
  return html.replace(/<(\/?)h([1-6])([^>]*)>/gi, (_m, closing: string, lvl: string, rest: string) => {
    if (closing) return `</h${stack.pop() ?? Number(lvl)}>`;
    const next = prev ? Math.max(1, Math.min(Number(lvl), prev + 1)) : Number(lvl);
    stack.push(next);
    prev = next;
    return `<h${next}${rest}>`;
  });
}

// Does this attachment carry document content a reader needs to reach?
function isDocumentAttachment(a: Attachment): boolean {
  return a.kind === 'PDF' || a.type === 'PDF' || /\.pdf$/i.test(a.name || '');
}

const ADA_PACKAGE_CSS = `
  .ada-toc { background: #f4f6fb; border: 1px solid #d7dcea; border-radius: 10px;
    padding: 1rem 1.25rem; margin: 1.5rem 0 2rem; }
  .ada-toc h2 { margin-top: 0; font-size: 1.1rem; border: 0; padding: 0; }
  .ada-part { border-top: 3px double #17307a; padding-top: .5rem; margin-top: 3rem; }
  .ada-part-meta { font-size: .9rem; color: #43485a; margin: .25rem 0 1rem; }
  .ada-note { background: #fff6e6; border-left: 5px solid #a4620a; padding: .85rem 1rem;
    border-radius: 0 8px 8px 0; margin: 1rem 0; }
  .ada-back { font-size: .9rem; }
  @media print { .ada-back { display: none; } .ada-part { page-break-before: always; } }
`;

// Turn a rendered agenda (a full HTML document or a bare fragment) into an
// ADA/WCAG 2.1 AA-conformant standalone page. `title` names the document and
// `lang` is one of the app's language keys (Original/EN/ES/FR/ZH) or a BCP-47 code.
//
// Every PDF attachment becomes its own section, so the exported document is the
// whole packet — agenda and attachments, continuous. An attachment whose
// transcript has not been produced yet is still listed, with a notice: silently
// omitting it would leave a screen-reader user unaware that the packet contains
// a document they never saw.
export function makeAgendaHtmlAccessible(html: string, title: string, lang = 'Original', attachments?: Attachment[]): string {
  const langCode = ADA_LANG_CODES[lang] || lang || 'en';
  const safeTitle = escapeHtml(title || 'Agenda');
  const { css, body } = stripChromeDoc(html || '');
  // Apply the accessibility passes in order: fix contrast → resolve asset URLs →
  // promote headings → mark layout tables → hide repeated/decorative runs → bump
  // tiny type → guarantee image alts.
  let content = body || '<p>No content.</p>';
  content = fixContrastColors(content);
  content = absolutizeAssetUrls(content);
  content = promoteSectionHeadings(content);
  content = markLayoutTables(content);
  content = hideRepeatedFooters(content);
  content = hideFillLines(content);
  content = bumpTinyFonts(content);
  content = ensureImageAlt(content);

  const docFiles = (attachments || []).filter(isDocumentAttachment);

  // This page owns the single document <h1> and puts the agenda under an <h2>,
  // so the agenda's own outline has to start at h3 — a blind shift by one would
  // leave its top heading tied with the section title it sits inside.
  content = normalizeHeadings(content, 3);

  const toc = ['<li><a href="#part-agenda">Agenda</a></li>'];
  const parts = [
    `<section id="part-agenda" aria-labelledby="part-agenda-h" class="ada-part">
    <h2 id="part-agenda-h">Agenda</h2>
    ${content}
  </section>`,
  ];

  docFiles.forEach((att, i) => {
    const anchor = `part-att-${i + 1}`;
    const name = escapeHtml(att.name);
    toc.push(`<li><a href="#${anchor}">Attachment ${i + 1}: ${name}</a></li>`);

    const raw = att.accessibleTranscript ? transcriptBody(att.accessibleTranscript) : '';
    // The section title is an h2, so the transcript's outline starts at h3.
    const inner = raw.trim() ? ensureImageAlt(fixContrastColors(normalizeHeadings(raw, 3))) : '';
    const status = att.remediationStatus || att.preflightStatus;
    const pages = att.preflightReport?.page_count as number | undefined;
    const meta = [
      pages ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : '',
      status ? `accessibility status: ${escapeHtml(String(status))}` : '',
    ].filter(Boolean).join(' · ');

    parts.push(`<section id="${anchor}" aria-labelledby="${anchor}-h" class="ada-part">
    <h2 id="${anchor}-h">Attachment ${i + 1}: ${name}</h2>
    ${meta ? `<p class="ada-part-meta">${meta}</p>` : ''}
    ${att.downloadUrl ? `<p><a href="${escapeHtml(att.downloadUrl)}">Download the original PDF of ${name}</a></p>` : ''}
    ${inner || `<div class="ada-note"><p>The screen-reader accessible text of this attachment is still being prepared. Please download the original PDF above, or contact the City Clerk to request an alternative format.</p></div>`}
    <p class="ada-back"><a href="#ada-toc">Back to contents</a></p>
  </section>`);
  });

  const docCss = bumpTinyFonts(fixContrastColors(css || DOC_CSS));
  // Assembled first and repaired as a whole: only the finished packet shows
  // where every heading level actually lands.
  const inner = enforceHeadingFlow(
    `<header><h1 class="doc-title">${safeTitle}</h1></header>
    <nav id="ada-toc" class="ada-toc" aria-labelledby="ada-toc-h">
      <h2 id="ada-toc-h">Contents</h2>
      <ol>${toc.join('')}</ol>
    </nav>
${parts.join('\n')}`
  );

  return `<!doctype html>
<html lang="${langCode}">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${safeTitle}</title>
  <meta name="description" content="${safeTitle} — accessible agenda packet including all attachment documents."/>
  <style>${docCss}
${ADA_OVERRIDE_CSS}
${ADA_PACKAGE_CSS}</style>
</head>
<body>
  <a class="ada-skip" href="#ada-main">Skip to main content</a>
  <main id="ada-main" tabindex="-1">
${inner}
  </main>
</body>
</html>`;
}

// Open a print window for the document so the user can save it as a PDF.
export function printAgendaDocument(docHtml: string): void {
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(docHtml);
  win.document.close();
  win.focus();
  // Give the iframe/images a tick to lay out before invoking print.
  setTimeout(() => win.print(), 300);
}
