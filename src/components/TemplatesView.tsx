"use client";

import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Card, Button, Space, Tag, Row, Col, Form, Input, Select, Radio, Divider, Popconfirm, App, Segmented, Modal, Alert, Checkbox } from 'antd';
import { ResponsiveTable, CardField } from './ResponsiveTable';
import {
  PlusOutlined,
  UnorderedListOutlined,
  AppstoreOutlined,
  ArrowLeftOutlined,
  FileTextOutlined,
  ApartmentOutlined,
  UserOutlined,
  CalendarOutlined,
  EditOutlined,
  DeleteOutlined,
  FullscreenOutlined,
  HolderOutlined,
  DownOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { Template } from '../data/mockData';
import { templatesApi } from '../lib/services';
import { ApiError } from '../lib/api';
import { RichTextEditor } from './RichTextEditor';

// Default branded header shown at the top of a previewed template when the
// template itself does not define a header block.
const DEFAULT_LOGO_HEADER = `
  <div style="text-align:center; padding:10px 0 14px; border-bottom:3px solid #fc6520; margin-bottom:16px;">
    <img src="/label.png" alt="LRGVDC" style="height:46px; object-fit:contain; display:inline-block;" />
  </div>
`;

function parseSmartyHtml(layout: string, agenda: any): string {
  // Strip Smarty comments: {*** ... ***}
  let cleanLayout = layout.replace(/\{\*\*\*[\s\S]*?\*\*\*\}/g, "");

  // Strip {literal} and {/literal} tags but keep their inner contents (like css style blocks)
  cleanLayout = cleanLayout.replace(/\{\/?literal\}/g, "");

  // Helper to extract a block's content from the template structure
  // It handles {if $ShowHeader} / {elseif ...} / {else} / {/if}
  const extractBlock = (startTagRegex: RegExp, endTagRegex: RegExp): string => {
    const startMatch = cleanLayout.match(startTagRegex);
    if (!startMatch || startMatch.index === undefined) return "";
    const startIndex = startMatch.index + startMatch[0].length;
    
    // Find next elseif or if/elseif/else/endif tag that closes this block
    const subStr = cleanLayout.substring(startIndex);
    const endMatch = subStr.match(endTagRegex);
    if (!endMatch || endMatch.index === undefined) return subStr;
    return subStr.substring(0, endMatch.index);
  };

  // Extract blocks. Header/footer may appear either as their own {if} block or
  // as an {elseif} branch of a shared conditional — accept both shapes, or the
  // preview silently drops them.
  const headerHtml =
    extractBlock(/\{if\s+\$ShowHeader\}/, /\{elseif|\{else|\{\/if\}/)
    || extractBlock(/\{elseif\s+\$ShowHeader\}/, /\{elseif|\{else|\{\/if\}/);
  const nonOrderedHtml = extractBlock(/\{elseif\s+\$CurrentItem\.Type\s*==\s*"Agenda"\s*&&\s*\$CurrentItem\.IsOrderedAgenda\s*==\s*"0"\}/, /\{elseif|\{else|\{\/if\}/);
  const orderedHtml = extractBlock(/\{elseif\s+\$CurrentItem\.Type\s*==\s*"Agenda"\}/, /\{elseif|\{else|\{\/if\}/);
  const documentHtml = extractBlock(/\{elseif\s+\$CurrentItem\.Type\s*==\s*"Document"\}/, /\{elseif|\{else|\{\/if\}/);
  const footerHtml =
    extractBlock(/\{elseif\s+\$ShowFooter\}/, /\{elseif|\{else|\{\/if\}/)
    || extractBlock(/\{if\s+\$ShowFooter\}/, /\{elseif|\{else|\{\/if\}/);

  // Helper to replace standard placeholders
  const replacePlaceholders = (html: string, vars: Record<string, string>): string => {
    let output = html;
    for (const [key, val] of Object.entries(vars)) {
      const regex = new RegExp(`\\{\\$${key.replace(/\./g, "\\.")}\\s*(?:\\|[^}]*)?\\}`, "g");
      output = output.replace(regex, val);
    }
    return output;
  };

  // Compile Date variables
  let dateObj = new Date();
  if (agenda.dueDate) {
    const parsed = new Date(agenda.dueDate);
    if (!isNaN(parsed.getTime())) {
      dateObj = parsed;
    }
  }
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const dateVars = {
    AgendaTitle: agenda.title,
    MonthName: months[dateObj.getMonth()],
    Day: String(dateObj.getDate()).padStart(2, "0"),
    Year: String(dateObj.getFullYear()),
    Description: agenda.departmentName || "General Municipal Board",
  };

  let compiledHtml = "";

  // 1. Render Header — fall back to the default LRGVDC logo header when the
  // template doesn't define its own.
  if (headerHtml) {
    compiledHtml += replacePlaceholders(headerHtml, dateVars);
  } else {
    compiledHtml += DEFAULT_LOGO_HEADER;
  }

  // 2. Render Main Agenda Item
  const agendaVars = {
    "CurrentItem.itemnumber": "1.0",
    "CurrentItem.linkedtitle": `${agenda.title}<br/><br/>${agenda.content || ''}`,
  };
  // Only use an extracted block if it carries the content placeholder; these
  // templates nest {if} blocks, so naive extraction can truncate before the
  // title/content. Otherwise inject a clean, guaranteed agenda body.
  const agendaBlock =
    orderedHtml && orderedHtml.includes('linkedtitle') ? orderedHtml
    : nonOrderedHtml && nonOrderedHtml.includes('linkedtitle') ? nonOrderedHtml
    : '';
  if (agendaBlock) {
    compiledHtml += replacePlaceholders(agendaBlock, agendaVars);
  } else {
    compiledHtml += `<div style="clear:both; padding:18px 0;"><h2 class="bigRed" style="color:#fc6520; font-size:18pt; margin:0 0 10px;">${agenda.title}</h2><div>${agenda.content || ''}</div></div>`;
  }

  // 3. Render Documents (Attachments)
  if (agenda.attachments && agenda.attachments.length > 0) {
    agenda.attachments.forEach((att: any) => {
      if (documentHtml) {
        const docVars = {
          "CurrentItem.LinkedName": `<a href="${att.downloadUrl || '#'}" target="_blank" style="color: #0b179d; font-weight: bold; text-decoration: underline;">${att.name}</a>`,
        };
        compiledHtml += replacePlaceholders(documentHtml, docVars);
      } else {
        compiledHtml += `<div style="padding-left: 20px; font-size: 13px; margin-bottom: 5px;">Attachment: <a href="${att.downloadUrl || '#'}" target="_blank">${att.name}</a></div>`;
      }
    });
  }

  // 4. Render Footer
  if (footerHtml) {
    compiledHtml += replacePlaceholders(footerHtml, dateVars);
  }

  // Wrap in basic HTML tags if not present
  if (!compiledHtml.includes("<body")) {
    compiledHtml = `
      <html>
        <head>
          <style>
            body { font-family: "Times New Roman", Times, serif; font-size: 14px; padding: 20px; color: #333; }
            h1.bigRed { font-size: 18pt; color: #fc6520; margin: 0; }
            .nameH { color: #fc6520; text-decoration: underline; display: block; font-weight: bold; margin-top: 5px; }
            .names { font-size: 8pt; text-align: left; }
            .sno { width: 100%; border-bottom: 3px black solid; margin-bottom: 15px; }
            .red { color: #fc6520; }
            .lvl1 td { padding: 5px; border: 4px double blue; background-color: cornflowerblue; color: white; }
            table { width: 100%; border-collapse: collapse; }
            td { vertical-align: top; }
          </style>
        </head>
        <body>
          ${compiledHtml}
        </body>
      </html>
    `;
  }

  return swapDefaultLogo(compiledHtml);
}

// Default styling used by the preview, so the Visual editor can look like it.
const DEFAULT_PREVIEW_CSS = `
body { font-family: "Times New Roman", Times, serif; font-size: 14px; color: #333; }
h1.bigRed { font-size: 18pt; color: #fc6520; margin: 0; }
.nameH { color: #fc6520; text-decoration: underline; display: block; font-weight: bold; margin-top: 5px; }
.names { font-size: 8pt; text-align: left; }
.sno { width: 100%; border-bottom: 3px black solid; margin-bottom: 15px; }
.red { color: #fc6520; }
table { width: 100%; border-collapse: collapse; }
td { vertical-align: top; }
ul { list-style-type: disc; padding-left: 2em; margin: 1em 0; }
ol { list-style-type: decimal; padding-left: 2em; margin: 1em 0; }
.agenda-section-body, p { white-space: pre-wrap; word-wrap: break-word; }
`;

// Split a layout into its style chrome (kept verbatim) and the editable body, so
// the Visual editor shows the visible content while CSS/wrappers are preserved.
function stripChrome(html: string): { css: string; body: string } {
  let css = '';
  const body = (html || '')
    .replace(/\{\/?literal\}/gi, '')
    .replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_m, c: string) => { css += c + '\n'; return ''; })
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\/?html[^>]*>/gi, '')
    .replace(/<\/?body[^>]*>/gi, '')
    .trim();
  return { css: css.trim(), body };
}

function recombineChrome(css: string, body: string): string {
  return (css.trim() ? `<style>\n${css.trim()}\n</style>\n` : '') + body;
}

// --- Section-wise template model -------------------------------------------
// A template can be built as an ordered list of agenda sections (heading +
// "standard text" body + an auto-letter "numbered" flag). Sections are
// serialized into `html_layout`: a machine-readable base64 block for perfect
// round-tripping, followed by the rendered HTML used for preview/print.
// kind 'section' = titled agenda section (blue bar + body); kind 'header' = a raw
// HTML block (logo/header, the red running label, footer) rendered as-is. A header
// block marked `running` repeats at the top of every page when printed.
type Section = { id: string; kind?: 'section' | 'header'; title: string; body: string; numbered: boolean; running?: boolean; newPage?: boolean };

// The orange running label shown at the top-left of every agenda page.
const DEFAULT_RUNNING_HEADER = `<div style="color:#fc6520;font-weight:bold;font-size:13px;line-height:1.25;text-align:left;">REGULAR MEETING<br/>{$MonthName} {$Day}, {$Year}</div>`;

// Roll-call block reused by both "Call to Order" sections.
const ROLL_CALL = `<p><strong>ROLL CALL:</strong></p>
<p style="margin-left:28px;line-height:2;">
Councilor Jeannette&nbsp;&nbsp;&nbsp;__________<br/>
Councilor Meza&nbsp;&nbsp;&nbsp;__________<br/>
Councilor Uptergrove&nbsp;&nbsp;&nbsp;__________<br/>
Mayor Pro Tem Ramos&nbsp;&nbsp;&nbsp;__________<br/>
Mayor Reyes&nbsp;&nbsp;&nbsp;__________
</p>`;

// The masthead: logo + AGENDA + date + council / manager / attorney roster.
// Placeholders ({$AgendaTitle}, {$MonthName}…) are filled at render time.
const ADELANTO_HEADER_HTML = `<table width="100%" cellpadding="4" style="table-layout:fixed;width:100%;border-bottom:3px solid #000;border-collapse:collapse;font-size:9pt;">
  <tr>
    <td width="22%" valign="top" style="width:22%;vertical-align:top;"><img src="/label.png" alt="City of Adelanto" style="width:130px;height:auto;" /></td>
    <td width="50%" valign="top" style="width:50%;text-align:center;color:#0b179d;vertical-align:top;">
      <div style="font-size:18pt;color:#fc6520;font-weight:bold;">AGENDA</div>
      <div style="font-weight:bold;">{$AgendaTitle}</div>
      <div style="font-size:16pt;color:#fc6520;font-weight:bold;">{$MonthName} {$Day}, {$Year}</div>
    </td>
    <td width="28%" valign="top" style="width:28%;text-align:left;vertical-align:top;font-size:8pt;line-height:1.35;">
      <span style="color:#fc6520;text-decoration:underline;font-weight:bold;display:block;">City&nbsp;Council</span>
      Gabriel&nbsp;Reyes,&nbsp;Mayor<br/>Daniel&nbsp;Ramos,&nbsp;Mayor&nbsp;Pro&nbsp;Tem<br/>Councilor&nbsp;Jeannette<br/>Angelo&nbsp;Meza,&nbsp;Councilor<br/>Amanda&nbsp;Uptergrove,&nbsp;Councilor
      <span style="color:#fc6520;text-decoration:underline;font-weight:bold;display:block;margin-top:6px;">City&nbsp;Manager</span>Jessie&nbsp;Flores
      <span style="color:#fc6520;text-decoration:underline;font-weight:bold;display:block;margin-top:6px;">City&nbsp;Attorney</span>Todd&nbsp;Litfin
    </td>
  </tr>
  <tr>
    <td width="22%" valign="top" style="width:22%;vertical-align:top;font-size:8pt;">{$Description}</td>
    <td width="50%" valign="top" style="width:50%;text-align:center;color:#0b179d;vertical-align:top;">Adelanto&nbsp;Governmental&nbsp;Center<br/>City&nbsp;Council&nbsp;Chambers<br/>11600&nbsp;Air&nbsp;Expressway,&nbsp;Adelanto</td>
    <td width="28%" valign="top" style="width:28%;vertical-align:top;font-size:8pt;">Meetings&nbsp;held:<br/>2nd&nbsp;&amp;&nbsp;4th&nbsp;Wednesday</td>
  </tr>
</table>`;

// The footer / "Your City Government" boilerplate shown at the end of the agenda.
const ADELANTO_FOOTER_HTML = `<p>I, BRENDA LOPEZ, CITY CLERK OF THE CITY OF ADELANTO, OR MY DESIGNEE, HEREBY CERTIFY THAT A TRUE, ACCURATE COPY OF THE FOREGOING AGENDA WAS POSTED SEVENTY-TWO (72) HOURS PRIOR TO THE MEETING PER GOVERNMENT CODE 54954.2 IN THE GOVERNMENTAL CENTER'S DISPLAY CASE, 11600 AIR EXPRESSWAY, ADELANTO, CALIFORNIA.</p>
<div style="border-top:solid 2px #000;width:260px;float:right;text-align:center;margin-top:8px;"><em>Brenda Lopez, City Clerk, CMC</em></div>
<div style="clear:both;"></div>
<div style="text-align:center;margin-top:14px;"><span style="font-size:16pt;text-decoration:underline;font-weight:bold;">YOUR CITY GOVERNMENT</span></div>
<p><span style="color:#fc6520;text-decoration:underline;font-weight:bold;">CHARTER CITY:</span> Ratified by the electors of the City at an election on November 3, 1992. "A Charter City can do what the Charter permits it to do, so long as there is not direct violation of the State Constitution."</p>
<p><span style="color:#fc6520;text-decoration:underline;font-weight:bold;">CITY COUNCIL:</span> The City Council is the legislative and policy-making body of the City. The City Council is composed of one elected Mayor and four Council Members, elected at large (to represent the entire City), to serve four-year, staggered terms.</p>
<p><span style="color:#fc6520;text-decoration:underline;font-weight:bold;">CITY MANAGER:</span> The City Manager is the chief executive officer responsible for the administration of City affairs.</p>
<p><span style="color:#fc6520;text-decoration:underline;font-weight:bold;">CITY COUNCIL MEETING:</span> The regular meeting of your City Council is a vital part of the democratic process in the conduct of the City's affairs. These meetings are open to the public and conducted by your elected representatives who are responsible, as a body, for the operation of Adelanto's City Government. The Council appreciates your interest and urges citizen participation in government matters.</p>
<div style="text-align:center;margin-top:10px;"><span style="font-size:16pt;text-decoration:underline;font-weight:bold;">LEGISLATIVE TERMS</span></div>
<p><span style="color:#fc6520;text-decoration:underline;font-weight:bold;">ORDINANCES:</span> Ordinances are the means by which the City enacts its local laws. Unless an urgent situation exists, ordinances will first be presented at a Council meeting as a "first reading." At a subsequent Council meeting, there will be a second reading and adoption. Ordinances go into effect after a waiting period of thirty days, in most cases, during which time the summary of the ordinance is published in a local newspaper approved for this purpose.</p>
<p><span style="color:#fc6520;text-decoration:underline;font-weight:bold;">RESOLUTIONS:</span> Resolutions and minute orders are the means by which the City Council formally adopts policies or approves specific actions. These go into effect when adopted.</p>`;

// Starter set of sections for a City of Adelanto Council agenda (matches the sample PDF).
const ADELANTO_DEFAULT_SECTIONS: Omit<Section, 'id'>[] = [
  { kind: 'header', running: false, numbered: false, title: 'Meeting Header (logo & roster)', body: ADELANTO_HEADER_HTML },
  {
    kind: 'header', running: false, numbered: false, title: 'Public Notice',
    body: `<p>City Council, essential staff, and the public are allowed to be physically present inside Council Chambers and will be seated the recommended distance from each other. Public participation is also call-in or via written correspondence.</p>
<p><strong>NOTE: PLEASE TURN CELL PHONES OFF OR PLACE THEM ON VIBRATE DURING THE CITY COUNCIL MEETING AS A COURTESY TO OTHERS.</strong> <em>Thank you, Administrative Staff</em></p>
<p>The City Council Agenda packet may be reviewed by the public at the reception counter in City Hall. Any writings or documents pertaining to an open session item, provided to a majority of the City Council within 72 hours of a regular meeting, shall be made available for public inspection at the reception counter in City Hall at 11600 Air Expressway, Adelanto, CA 92301, during normal business hours. Members of the public can view the agenda or download any staff reports in advance by accessing the City website at <a href="http://www.ci.adelanto.ca.us">www.ci.adelanto.ca.us</a> on Thursday the week before the scheduled meeting.</p>
<p><strong><em>AMERICANS WITH DISABILITIES ACT:</em></strong> In compliance with the Americans with Disabilities Act, if you need special assistance to participate in this meeting, please contact the City Clerk at (760) 246-2300, ext. 11123, no later than seventy-two (72) hours prior to the meeting per 28 CFR 34.102.104.</p>
<p>All of our meetings are streamed live at <a href="https://adelanto.granicus.com/ViewPublisher.php?view_id=1">https://adelanto.granicus.com/ViewPublisher.php?view_id=1</a> and are also available for playback after the meeting. Participate via Zoom using any of the options below:</p>
<p>Teleconference: <a href="https://zoom.us/j/93146444676">https://zoom.us/j/93146444676</a><br/>Or Telephone: 1-669-900-6833 &nbsp;&middot;&nbsp; Webinar ID: 931 4644 4676 &nbsp;&middot;&nbsp; Passcode: 7601</p>
<p><strong>Submit written comments:</strong> We encourage submittal of written comments supporting, opposing, or otherwise commenting on an agenda item, for distribution to the City Council prior to the meeting. Send emails to <a href="mailto:blopez@adelantoca.gov">blopez@adelantoca.gov</a>; written correspondence may be sent to Brenda Lopez, 11600 Air Expressway, Adelanto, CA 92301.</p>`,
  },
  {
    kind: 'section', numbered: false, title: 'RULES OF DECORUM',
    body: `<p>Members of the Public are advised that all PAGERS, CELLULAR TELEPHONES and any OTHER COMMUNICATION DEVICES are to be turned off upon entering the City Council Chambers. If you need to have a discussion with someone in the audience, kindly step out into the lobby. Under the Government Code, the City Council may regulate disruptive behavior that impedes the City Council Meeting.</p>
<p>Disruptive conduct may include, but is not limited to:</p>
<ul>
<li>Screaming or yelling during another audience member's public comments period;</li>
<li>Profane language directed at individuals in the meeting room;</li>
<li>Throwing objects at other individuals in the meeting room;</li>
<li>Physical or verbal altercations with other individuals in the meeting room; and</li>
<li>Going beyond the allotted three-minute public comment period granted.</li>
</ul>
<p>When a person's or group's conduct disrupts the meeting, the Mayor or presiding officer will request that the person or group stop the disruptive behavior, and WARN the person or group that they will be asked to leave the meeting room if the behavior continues. If the person or group refuses to stop the disruptive behavior, the Mayor or presiding officer may order the person or group to leave the meeting room, and may request that those persons be escorted from the meeting room. Any person who, without authority of law, willfully disturbs or breaks up a City Council meeting is guilty of a misdemeanor. (Pen. Code, &sect; 403.) It should also be noted that any person who WILLFULLY disturbs or breaks up the City Council meeting may be arrested for a misdemeanor offense. (Penal Code, &sect; 403.)</p>
<p>MEMBERS OF THE PUBLIC WISHING TO ADDRESS THE CITY COUNCIL MEMBERS ARE REQUIRED TO FILL OUT A SPEAKER REQUEST FORM AND PLACE IT IN THE TRAY ON THE PODIUM PRIOR TO MEETING. <em>Thank you, Administrative Staff</em></p>`,
  },
  { kind: 'section', numbered: true, title: 'CALL TO ORDER — CLOSED SESSION', body: ROLL_CALL },
  { kind: 'section', numbered: true, title: 'DELETIONS/ADDITIONS TO AGENDA', body: '' },
  { kind: 'section', numbered: true, title: 'APPROVAL OF AGENDA', body: '' },
  { kind: 'section', numbered: true, title: 'ANNOUNCEMENT OF CLOSED SESSION ITEMS', body: '' },
  { kind: 'section', numbered: true, title: 'CONVENE INTO CLOSED SESSION', body: `<p><em>TIME:</em>&nbsp;&nbsp;__________</p>` },
  { kind: 'section', numbered: true, title: 'CALL TO ORDER — REGULAR MEETING', body: ROLL_CALL },
  { kind: 'section', numbered: true, title: 'INVOCATION / FLAG SALUTE', body: `<p>INVOCATION:&nbsp;&nbsp;__________________________</p><p>FLAG SALUTE:&nbsp;&nbsp;__________________________</p>` },
  { kind: 'section', numbered: true, title: 'CLOSED SESSION REPORT', body: '' },
  { kind: 'section', numbered: true, title: "CITY MANAGER'S ANNOUNCEMENTS AND REPORT", body: '' },
  { kind: 'section', numbered: true, title: 'CITY COUNCIL ANNOUNCEMENTS AND REPORTS', body: '' },
  { kind: 'section', numbered: true, title: 'PRESENTATIONS', body: '' },
  {
    kind: 'section', numbered: true, title: 'PUBLIC COMMUNICATIONS',
    body: `<p>This is the time and place for members of the public to comment on any matter within the jurisdiction of the City Council. Members of the public wishing to address the City Council Members on items not on the agenda can push *9 on their telephones to raise their hands. The City Clerk will call on you in the order received. You will be asked to un-mute — to do so you must push *6. Please state your name for the record. There is a time limit of three (3) minutes.</p>
<p>Members of the audience may address the City Council on non-agenda items; however, in accordance with Government Code section 54954.2, the City Council may not take action on an item not appearing on the agenda.</p>`,
  },
  { kind: 'header', running: false, numbered: false, title: 'Footer — Declaration & Your City Government', body: ADELANTO_FOOTER_HTML },
];

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Unicode-safe base64 so section bodies (which contain arbitrary HTML) never
// break the surrounding HTML comment.
const b64encode = (s: string): string => btoa(unescape(encodeURIComponent(s)));
const b64decode = (b: string): string => decodeURIComponent(escape(atob(b)));

// ---- Rendering Smarty header/footer blocks for the preview -----------------
const SMARTY_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Representative values so placeholders show real-looking data in the preview.
// The date defaults to today so the header reflects the current date; pass a
// specific meeting date to preview a real agenda's date.
function smartyPreviewVars(dateInput?: string | Date, templateName?: string): Record<string, string> {
  let d = dateInput ? new Date(dateInput) : new Date();
  if (isNaN(d.getTime())) d = new Date();
  return {
    Title: 'Agenda',
    AgendaTitle: templateName || 'REGULAR MEETING OF THE ADELANTO CITY COUNCIL',
    MonthName: SMARTY_MONTHS[d.getMonth()],
    Day: String(d.getDate()).padStart(2, '0'),
    Year: String(d.getFullYear()),
    Description: 'Adelanto City Council',
  };
}

function replaceSmartyVars(html: string, vars: Record<string, string>): string {
  let out = html;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{\\$${k}\\s*(?:\\|[^}]*)?\\}`, 'g'), v);
  }
  return out;
}

// Use the bundled Adelanto logo in place of the external Granicus logo asset.
const swapDefaultLogo = (html: string): string =>
  html.replace(/(?:https?:)?\/\/webcontent\.granicusops\.com\/content\/[^"'\s)]*logo\.png/gi, '/label.png');

// Remove any Smarty directives left over so they don't render as literal text.
function stripSmartyLeftovers(html: string): string {
  return swapDefaultLogo(html
    .replace(/\{\*\*\*[\s\S]*?\*\*\*\}/g, '')
    .replace(/\{\*[\s\S]*?\*\}/g, '')
    .replace(/\{assign[^}]*\}/gi, '')
    .replace(/\{\/?literal\}/gi, '')
    .replace(/\{\/?if[^}]*\}/gi, '')
    .replace(/\{elseif[^}]*\}/gi, '')
    .replace(/\{else\}/gi, '')
    .replace(/\{\$[^}]*\}/g, ''));
}

// Render just the $ShowHeader portion of a Granicus template (logo + AGENDA +
// council/manager/attorney names + the public notice) — not the per-item or
// footer branches — with placeholders filled and stray Smarty removed.
function renderGranicusHeader(raw: string, templateName?: string): { css: string; body: string } {
  const clean = raw.replace(/\{\*\*\*[\s\S]*?\*\*\*\}/g, '').replace(/\{\/?literal\}/g, '');
  let block = clean;
  const startM = clean.match(/\{if\s+\$ShowHeader\}/);
  if (startM && startM.index !== undefined) {
    const rest = clean.substring(startM.index + startM[0].length);
    const endM = rest.match(/\{elseif|\{else\}|\{\/if\}/);
    block = endM && endM.index !== undefined ? rest.substring(0, endM.index) : rest;
  }
  block = stripSmartyLeftovers(replaceSmartyVars(block, smartyPreviewVars(undefined, templateName)));
  return stripChrome(block);
}

// Render any header block for preview: Granicus header, other Smarty, or raw HTML.
function renderHeaderBlock(raw: string, templateName?: string): { css: string; body: string } {
  if (/\{if\s+\$ShowHeader\}/.test(raw)) return renderGranicusHeader(raw, templateName);
  if (/\{if|\{\$|\{else|\{assign|\{literal/.test(raw)) {
    const cleaned = stripSmartyLeftovers(replaceSmartyVars(raw, smartyPreviewVars(undefined, templateName)));
    return stripChrome(cleaned);
  }
  return { css: '', body: raw };
}

function sectionsRenderBody(sections: Section[]): string {
  let letter = 0;
  return sections.map(s => {
    if (s.kind === 'header') {
      return `<div class="agenda-header-block${s.running ? ' agenda-running-header' : ''}" style="margin-bottom:12px;${s.newPage ? 'page-break-before:always;' : ''}">${s.body || ''}</div>`;
    }
    const title = (s.title || '').trim();
    let prefix = '';
    // The auto-letter only exists on a visible title bar; an empty heading
    // renders nothing (no "Untitled" placeholder) and consumes no letter.
    if (s.numbered && title) { prefix = `${String.fromCharCode(65 + letter)}.  `; letter++; }
    return `<div class="agenda-section" style="margin-bottom:14px;${s.newPage ? 'page-break-before:always;' : ''}">
  ${title ? `<div class="agenda-section-title" style="text-align:center;font-weight:bold;text-transform:uppercase;padding:6px 8px;border:2px solid #1e3a8a;background:#93c5fd;color:#0b1e5b;">${prefix}${escapeHtml(title)}</div>` : ''}
  ${s.body ? `<div class="agenda-section-body" style="padding:10px 6px;">${s.body}</div>` : ''}
</div>`;
  }).join('\n');
}

function sectionsToHtml(sections: Section[]): string {
  return `<!--SECTIONS:${b64encode(JSON.stringify(sections))}-->\n${sectionsRenderBody(sections)}`;
}

function htmlToSections(html: string): Section[] | null {
  const m = (html || '').match(/<!--SECTIONS:([A-Za-z0-9+/=]*)-->/);
  if (!m) return null;
  try {
    const arr = JSON.parse(b64decode(m[1]));
    if (Array.isArray(arr)) return arr as Section[];
  } catch { /* fall through */ }
  return null;
}

// Reconstruct the structured section model from the *rendered* agenda markup that
// `sectionsRenderBody` produces. Unlike `htmlToSections` (which reads a frozen
// base64 snapshot), this reflects whatever is currently in the HTML — so edits
// made in the Custom HTML editor flow back to the sections model and the preview.
// Returns null when the HTML has no agenda markup at all (genuinely custom/Smarty).
let parseCounter = 0;
function parseSectionMarkup(html: string): Section[] | null {
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') return null;
  const src = (html || '').replace(/<!--SECTIONS:[A-Za-z0-9+/=]*-->/g, '');
  const doc = new DOMParser().parseFromString(`<div id="__root">${src}</div>`, 'text/html');
  const root = doc.getElementById('__root');
  if (!root) return null;
  // Only treat this as section markup if it actually contains agenda blocks;
  // otherwise let the caller fall back to Smarty/plain-HTML handling.
  if (!root.querySelector('.agenda-section, .agenda-header-block, .agenda-block')) return null;
  const out: Section[] = [];
  Array.from(root.children).forEach((el) => {
    const node = el as HTMLElement;
    const id = `sec-p${++parseCounter}`;
    const newPage = /page-break-before\s*:\s*always/i.test(node.getAttribute('style') || '');
    if (node.classList.contains('agenda-section')) {
      const titleEl = node.querySelector('.agenda-section-title');
      const bodyEl = node.querySelector('.agenda-section-body');
      let title = (titleEl?.textContent || '').trim();
      // Strip the auto-letter prefix ("A.  ") so it isn't baked into the title.
      const numbered = /^[A-Z]\.\s/.test(title);
      if (numbered) title = title.replace(/^[A-Z]\.\s+/, '');
      out.push({ id, kind: 'section', title, body: (bodyEl?.innerHTML || '').trim(), numbered, newPage });
    } else if (node.classList.contains('agenda-header-block') || node.classList.contains('agenda-block')) {
      out.push({ id, kind: 'header', title: '', body: node.innerHTML.trim(), numbered: false, running: node.classList.contains('agenda-running-header'), newPage });
    } else {
      // Stray content the user added outside a section wrapper — keep it as a
      // raw header block so nothing typed in the HTML editor is lost.
      out.push({ id, kind: 'header', title: '', body: node.outerHTML, numbered: false, running: false, newPage });
    }
  });
  return out.length ? out : null;
}

// The preview iframe hosts a standalone document, so it can't inherit the app's
// `dark` class. In BOTH themes the agenda renders as white "pages" (it is a
// printable document) floating on a desk-colored canvas — light gray desk in
// light mode, deep navy in dark — so the preview reads like the final PDF.
// Docs marked data-paged draw their own per-page sheets; other docs get a
// single sheet with dashed guides where the PDF's page breaks will fall.
function withPreviewCanvas(doc: string, theme: 'light' | 'dark'): string {
  const desk = theme === 'dark' ? '#0b1220' : '#e2e8f0';
  const shadow = theme === 'dark'
    ? '0 1px 2px rgba(0,0,0,.6),0 12px 32px rgba(0,0,0,.55)'
    : '0 1px 2px rgba(15,23,42,.10),0 10px 28px rgba(15,23,42,.16)';
  const paged = doc.includes('data-paged');
  const css = paged
    ? `<style id="preview-canvas">
    html{background:${desk};padding:24px 12px;box-sizing:border-box;min-height:100%;}
    body{background:transparent !important;}
  </style>`
    : `<style id="preview-canvas">
    html{background:${desk};padding:24px 16px;box-sizing:border-box;min-height:100%;}
    /* Fixed page width so the layout never reflows/overlaps; the script below
       scales the whole page down to fit narrow screens (like zooming out a PDF). */
    body{background-color:#ffffff !important;width:860px !important;min-height:1086px;margin:0 auto !important;border-radius:10px;box-shadow:${shadow};box-sizing:border-box;
      /* Dashed guides mark approximate PDF page boundaries (US letter ratio). */
      background-image:repeating-linear-gradient(to bottom, transparent 0, transparent 1084px, #cbd5e1 1084px, #cbd5e1 1086px) !important;}
  </style>
  <script id="preview-fit">(function(){var W=860;function fit(){var b=document.body;if(!b)return;var avail=document.documentElement.clientWidth-32;b.style.zoom=String(Math.min(1,avail/W));}window.addEventListener('resize',fit);window.addEventListener('DOMContentLoaded',fit);window.addEventListener('load',fit);setTimeout(fit,50);})();</script>`;
  if (/<\/head>/i.test(doc)) return doc.replace(/<\/head>/i, `${css}</head>`);
  if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, m => `${m}${css}`);
  if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, m => `${m}<head>${css}</head>`);
  return `<html><head>${css}</head><body>${doc}</body></html>`;
}

// Preview = the agenda paginated like the real PDF: content flows continuously
// and is split into US-letter-ratio sheets by MEASURED height (a small script
// inside the iframe moves blocks onto a page until it is full, then starts the
// next one). Every sheet carries the orange running header and a page number.
function sectionsPreviewDoc(sections: Section[], templateName?: string): string {
  if (!sections.length) {
    return `<html><head></head><body style="font-family:sans-serif;color:#94a3b8;text-align:center;padding:48px;">Add sections to see the agenda preview.</body></html>`;
  }
  let collectedCss = '';
  let letter = 0;

  // Running header/footer blocks repeat on every page. More than one is supported
  // (a typical agenda has BOTH a running header and a running footer): a running
  // block positioned before the first non-running block repeats at the TOP; one
  // positioned after content repeats at the BOTTOM. Every added block must be
  // accounted for — the old single-slot `.find()` silently dropped extras.
  const runningBlocks = sections.filter(s => s.kind === 'header' && !!s.running);
  const firstContentIdx = sections.findIndex(s => !(s.kind === 'header' && s.running));
  const runningHeaders = runningBlocks.filter(s => firstContentIdx === -1 || sections.indexOf(s) < firstContentIdx);
  const runningFooters = runningBlocks.filter(s => firstContentIdx !== -1 && sections.indexOf(s) > firstContentIdx);
  const renderRunning = (blocks: Section[]): string =>
    blocks.map(s => {
      const r = renderHeaderBlock(s.body || '', templateName);
      if (r.css) collectedCss += r.css + '\n';
      return `<div class="agenda-running-header">${r.body}</div>`;
    }).join('');
  // Fall back to the default running header only when the user configured none.
  const rhBody = runningHeaders.length
    ? renderRunning(runningHeaders)
    : `<div class="agenda-running-header">${renderHeaderBlock(DEFAULT_RUNNING_HEADER, templateName).body}</div>`;
  const rfBody = renderRunning(runningFooters);

  const flowParts = sections
    .filter(s => !runningBlocks.includes(s)) // repeated per-page, not inline
    .map(s => {
      if (s.kind === 'header') {
        // Header/footer block (logo, names, certification, etc.) flows in order.
        const { css, body } = renderHeaderBlock(s.body || '', templateName);
        if (css) collectedCss += css + '\n';
        return `<div class="agenda-block"${s.newPage ? ' data-newpage="1"' : ''}>${body}</div>`;
      }
      const title = (s.title || '').trim();
      let prefix = '';
      if (s.numbered && title) { prefix = `${String.fromCharCode(65 + letter)}.  `; letter++; }
      return `<div class="agenda-section"${s.newPage ? ' data-newpage="1"' : ''}>
  ${title ? `<div class="agenda-section-title" style="text-align:center;font-weight:bold;text-transform:uppercase;padding:6px 8px;border:2px solid #1e3a8a;background:#93c5fd;color:#0b1e5b;">${prefix}${escapeHtml(title)}</div>` : ''}
  ${s.body ? `<div class="agenda-section-body" style="padding:10px 6px;">${s.body}</div>` : ''}
</div>`;
    });

  const hasHeaderBlock = sections.some(s => s.kind === 'header' && !runningBlocks.includes(s));
  const srcHtml = (hasHeaderBlock ? '' : `<div class="agenda-block">${DEFAULT_LOGO_HEADER}</div>`) + flowParts.join('\n');

  return `<html><head><style>
    body{font-family:"Times New Roman",Times,serif;font-size:14px;color:#222;padding:0;margin:0;}
    /* List indentation + body padding must also apply to blocks the paginator
       lifted out of their .agenda-section-body wrapper. */
    .agenda-section-body ul,.agenda-section-body ol,
    .agenda-page-body ul,.agenda-page-body ol{margin:6px 0 6px 24px;}
    ul,ol{padding-left:18px;}
    .agenda-flow-body{padding:0 6px;}
    /* Each page is a US-letter-ratio sheet, like the generated PDF. */
    .agenda-page{position:relative;background:#fff;width:840px;max-width:100%;height:1086px;margin:0 auto 28px;padding:46px 54px 64px;border-radius:8px;box-shadow:0 1px 3px rgba(15,23,42,.12),0 10px 26px rgba(15,23,42,.16);box-sizing:border-box;overflow:hidden;}
    .agenda-page-body{overflow:hidden;}
    .agenda-page-body > *{margin-bottom:14px;}
    .agenda-page-body > .agenda-flow-body{margin-bottom:8px;}
    .agenda-page-body > .agenda-section-title{margin-top:4px;}
    .agenda-running-header{color:#fc6520;font-weight:bold;text-align:left;font-size:12px;line-height:1.3;margin-bottom:16px;}
    /* Running footer(s) pinned to the bottom of every page, above the page number. */
    .agenda-page-footer{position:absolute;left:54px;right:54px;bottom:34px;}
    .agenda-page-footer .agenda-running-header{margin-bottom:6px;}
    .agenda-page-footer .agenda-running-header:last-child{margin-bottom:0;}
    .agenda-page-num{position:absolute;bottom:18px;right:26px;font-size:10px;color:#94a3b8;font-family:Arial,sans-serif;}
    @media print {
      .agenda-page{box-shadow:none;border-radius:0;height:auto;width:auto;max-width:none;margin:0;padding:0.4in 0;overflow:visible;page-break-before:always;}
      .agenda-page:first-child{page-break-before:avoid;}
      .agenda-page-num{display:none;}
      [data-newpage="1"]{page-break-before:always;}
    }
    ${collectedCss}
  </style></head><body data-paged="1">
  <template id="rh-tpl"><div class="agenda-rh-zone">${rhBody}</div></template>
  <template id="rf-tpl">${rfBody}</template>
  <div id="src" style="position:absolute;left:-99999px;top:0;width:732px;">${srcHtml}</div>
  <div id="pages"></div>
  <script>
  (function () {
    var PAGE_H = 1086, PAD_T = 46, PAD_B = 64;
    var srcEl = document.getElementById('src');
    var pagesEl = document.getElementById('pages');
    var rhTpl = document.getElementById('rh-tpl');
    var rfTpl = document.getElementById('rf-tpl');
    var hasFooter = rfTpl && rfTpl.content && rfTpl.content.childElementCount > 0;

    function newPage() {
      var p = document.createElement('div');
      p.className = 'agenda-page';
      p.appendChild(document.importNode(rhTpl.content, true));
      var b = document.createElement('div');
      b.className = 'agenda-page-body';
      p.appendChild(b);
      if (hasFooter) {
        var f = document.createElement('div');
        f.className = 'agenda-page-footer';
        f.appendChild(document.importNode(rfTpl.content, true));
        p.appendChild(f);
      }
      var num = document.createElement('div');
      num.className = 'agenda-page-num';
      p.appendChild(num);
      pagesEl.appendChild(p);
      return b;
    }

    // Flatten the source into block-level chunks so long sections can split
    // across pages: a section contributes its title, then each body child.
    var blocks = [];
    Array.prototype.slice.call(srcEl.children).forEach(function (el) {
      var wantsNewPage = el.getAttribute('data-newpage') === '1';
      var startCount = blocks.length;
      if (el.classList.contains('agenda-section')) {
        var t = el.querySelector('.agenda-section-title');
        if (t) { t.setAttribute('data-title', '1'); blocks.push(t); }
        var bd = el.querySelector('.agenda-section-body');
        if (bd) {
          var kids = Array.prototype.slice.call(bd.childNodes).filter(function (n) {
            return !(n.nodeType === 3 && !n.textContent.trim());
          });
          kids.forEach(function (k) {
            if (k.nodeType === 3) {
              var w = document.createElement('div');
              w.appendChild(k);
              w.className = 'agenda-flow-body';
              blocks.push(w);
            } else {
              if (k.classList) k.classList.add('agenda-flow-body');
              blocks.push(k);
            }
          });
        }
      } else {
        blocks.push(el);
      }
      // "Start on a new page": carry the flag onto the section's first block.
      if (wantsNewPage && blocks.length > startCount && blocks[startCount].setAttribute) {
        blocks[startCount].setAttribute('data-newpage', '1');
      }
    });

    var body = newPage();
    var firstPage = pagesEl.querySelector('.agenda-page');
    var rhZone = firstPage.querySelector('.agenda-rh-zone');
    var rhH = (rhZone ? rhZone.offsetHeight : 0) + 16;
    var footEl = firstPage.querySelector('.agenda-page-footer');
    var footH = footEl ? footEl.offsetHeight + 16 : 0;
    var limit = PAGE_H - PAD_T - PAD_B - rhH - footH;

    blocks.forEach(function (blk) {
      if (blk.getAttribute && blk.getAttribute('data-newpage') === '1' && body.childElementCount > 0) {
        body = newPage();
      }
      body.appendChild(blk);
      if (body.offsetHeight > limit && body.childElementCount > 1) {
        // Overflow: move the block to a fresh page. If it left an orphaned
        // section title as the last element, carry the title along.
        var carry = [blk];
        var last = blk.previousElementSibling;
        if (last && last.getAttribute('data-title') === '1') carry.unshift(last);
        body = newPage();
        carry.forEach(function (c) { body.appendChild(c); });
      }
    });

    srcEl.parentNode.removeChild(srcEl);
    var all = pagesEl.querySelectorAll('.agenda-page');
    all.forEach(function (p, i) {
      p.querySelector('.agenda-page-num').textContent = 'Page ' + (i + 1) + ' of ' + all.length;
    });
  })();
  </script>
  </body></html>`;
}

const mockAgenda = {
  title: "Resolution to Install Crosswalks near Oakridge Elementary",
  content: "<h3>Subject</h3><p>Proposal details regarding installation of pedestrian safety crosswalks.</p>",
  dueDate: "2026-06-13",
  departmentName: "Planning & Zoning Commission",
  attachments: [
    { name: "Traffic_Study_Oakridge.pdf", downloadUrl: "#" },
    { name: "Crosswalk_Design_Concept.jpg", downloadUrl: "#" }
  ]
};

export const TemplatesView: React.FC = () => {
  const { templates, departments, refreshData, theme } = useApp();
  const { user } = useAuth();
  const isAdmin = user?.is_superuser || user?.role === 'Super Admin' || user?.role === 'Admin' || user?.role === 'Department Admin';
  const { message } = App.useApp();

  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [isEditing, setIsEditing] = useState(false);
  const [editingTpl, setEditingTpl] = useState<Template | null>(null);
  const [saving, setSaving] = useState(false);

  const [form] = Form.useForm();
  // Template name mirrored into state so the preview header updates live WITHOUT
  // Form.useWatch — which warns ("useForm not connected") whenever the
  // conditionally-rendered <Form> isn't mounted (e.g. the template list view).
  const [templateName, setTemplateName] = useState('');
  const [newFields, setNewFields] = useState<string[]>(['Subject', 'Recommendation', 'Fiscal Impact']);
  const [fieldInput, setFieldInput] = useState('');
  const [layoutType, setLayoutType] = useState<'fields' | 'html' | 'sections'>('fields');
  const [htmlLayout, setHtmlLayout] = useState('');

  // Section-wise builder state
  const [sections, setSections] = useState<Section[]>([]);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const sectionCounter = useRef(0);

  const letterMap = useMemo(() => {
    const map: Record<string, string> = {};
    let l = 0;
    sections.forEach(s => { if (s.numbered) { map[s.id] = String.fromCharCode(65 + l); l++; } });
    return map;
  }, [sections]);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const toggleExpand = (id: string) =>
    setExpandedKeys(prev => (prev.includes(id) ? prev.filter(k => k !== id) : [...prev, id]));

  const addSection = () => {
    const id = `sec-${++sectionCounter.current}`;
    setSections(prev => {
      const next: Section[] = [...prev, { id, kind: 'section', title: '', body: '', numbered: true }];
      latestSectionsRef.current = next;
      return next;
    });
    setExpandedKeys(prev => [...prev, id]);
  };
  const addHeaderSection = () => {
    const id = `sec-${++sectionCounter.current}`;
    setSections(prev => {
      const next: Section[] = [...prev, { id, kind: 'header', title: 'Running header', body: DEFAULT_RUNNING_HEADER, numbered: false, running: true }];
      latestSectionsRef.current = next;
      return next;
    });
    setExpandedKeys(prev => [...prev, id]);
  };
  const removeSection = (id: string) => {
    setSections(prev => {
      const next = prev.filter(s => s.id !== id);
      latestSectionsRef.current = next;
      return next;
    });
    setExpandedKeys(prev => prev.filter(k => k !== id));
  };

  const loadAdelantoDefault = () => {
    const next = ADELANTO_DEFAULT_SECTIONS.map(s => ({ ...s, id: `sec-${++sectionCounter.current}` }));
    setSections(next);
    latestSectionsRef.current = next;
    setExpandedKeys([]);
  };
  const reorderSections = (from: number, to: number) =>
    setSections(prev => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      latestSectionsRef.current = copy;
      return copy;
    });

  // Switch layout mode. When moving to Sections with existing raw HTML, bring
  // that HTML in as a visible header block so it isn't lost/hidden. When leaving
  // Sections, keep the HTML view in sync with what was built.
  const changeLayoutMode = (next: 'fields' | 'html' | 'sections') => {
    if (next === 'sections') {
      if (layoutType === 'html') {
        // Leaving Custom HTML for Sections: the (possibly edited) htmlLayout is the
        // source of truth. Re-derive the sections from the *actual* markup so edits
        // made in Custom HTML flow back into Agenda Sections instead of being lost.
        const parsed = parseSectionMarkup(htmlLayout);
        if (parsed && parsed.length) {
          setSections(parsed);
          setExpandedKeys([]);
        } else if (htmlLayout.trim()) {
          // No agenda markup (e.g. hand-written custom HTML / the Visual editor
          // flattened the structure). Keep the content as one block so it persists.
          const id = `sec-${++sectionCounter.current}`;
          setSections([{ id, kind: 'header', title: 'Imported HTML', body: htmlLayout, numbered: false, running: false }]);
          setExpandedKeys([id]);
        }
      } else if (sections.length === 0 && htmlLayout.trim() && !parseSectionMarkup(htmlLayout)) {
        const id = `sec-${++sectionCounter.current}`;
        setSections([{ id, kind: 'header', title: 'Imported HTML', body: htmlLayout, numbered: false, running: false }]);
        setExpandedKeys([id]);
      }
    } else if (next === 'html' && sections.length > 0) {
      // Show clean, editable markup — no frozen base64 snapshot that would later
      // override the user's edits. The section model is rebuilt from this markup.
      setHtmlLayout(sectionsRenderBody(sections));
    }
    setLayoutType(next);
  };
  const latestSectionsRef = useRef<Section[]>(sections);
  // Keep ref up to date if sections change through other means (e.g. load/reorder)
  useEffect(() => { latestSectionsRef.current = sections; }, [sections]);

  const updateSection = (id: string, patch: Partial<Section>) =>
    setSections(prev => {
      const idx = prev.findIndex(s => s.id === id);
      if (idx === -1) return prev;
      const cur = prev[idx];
      // Bail out when nothing actually changes: returning the SAME array makes
      // React skip the re-render, which hard-stops any repeat-emit feedback loop
      // (e.g. a rich-text editor re-emitting identical HTML).
      const unchanged = (Object.keys(patch) as (keyof Section)[]).every(k => cur[k] === patch[k]);
      if (unchanged) return prev;
      const next = [...prev];
      next[idx] = { ...cur, ...patch };
      latestSectionsRef.current = next; // Sync update for save handler
      return next;
    });

  const allExpanded = sections.length > 0 && expandedKeys.length === sections.length;
  const toggleExpandAll = () => setExpandedKeys(allExpanded ? [] : sections.map(s => s.id));
  const [htmlEditMode, setHtmlEditMode] = useState<'visual' | 'html'>('visual');
  const [previewFullscreen, setPreviewFullscreen] = useState(false);

  const htmlPreview = useMemo(() => {
    let doc: string;
    if (layoutType === 'sections') {
      doc = sectionsPreviewDoc(sections, templateName);
    } else if (layoutType === 'fields') {
      // Block Fields: preview a mock agenda showing each configured content block
      // as a heading the agenda creator will fill in.
      const title = templateName || '{Agenda Title}';
      const blocks = newFields.length
        ? newFields.map(f =>
            `<h2 style="color:#fc6520;border-bottom:1px solid #e2e8f0;padding-bottom:4px;margin:18px 0 6px;">${escapeHtml(f)}</h2>` +
            `<p style="color:#94a3b8;font-style:italic;margin:0;">Content for &quot;${escapeHtml(f)}&quot; is completed by the agenda creator.</p>`
          ).join('')
        : '<p style="color:#94a3b8;font-style:italic;">No content blocks yet — add blocks above and they will appear here.</p>';
      doc = `<!doctype html><html><head><meta charset="utf-8"><style>${DEFAULT_PREVIEW_CSS}</style></head><body>${DEFAULT_LOGO_HEADER}<h1 style="font-size:20pt;color:#0f172a;margin:4px 0;">${escapeHtml(title)}</h1>${blocks}</body></html>`;
    } else if (!htmlLayout) {
      doc = `
        <html>
          <body style="display: flex; flex-direction: column; gap: 14px; align-items: center; justify-content: center; height: 100vh; font-family: sans-serif; color: #94a3b8; font-size: 13px; margin: 0; background-color: #f8fafc;">
            <img src="/label.png" alt="LRGVDC" style="height: 54px; object-fit: contain;" />
            <div>Start adding content — your layout preview will appear here.</div>
          </body>
        </html>
      `;
    } else {
      // Render the *current* agenda markup through the same paginated preview the
      // Sections tab uses, so the Custom HTML preview matches it exactly AND
      // reflects live edits (parseSectionMarkup reads the actual HTML, not a frozen
      // snapshot). Only genuinely hand-written HTML (no agenda markup) falls back.
      const parsedSections = parseSectionMarkup(htmlLayout);
      if (parsedSections && parsedSections.length) {
        doc = sectionsPreviewDoc(parsedSections, templateName);
      } else if (/\{if\s|\{\$|\{else\}|\{\/if\}/.test(htmlLayout)) {
        // Smarty-style template → compile it against the mock agenda.
        try {
          doc = parseSmartyHtml(htmlLayout, mockAgenda);
        } catch (e) {
          doc = `
        <html>
          <body style="font-family: monospace; font-size: 11px; color: #ef4444; padding: 20px; margin: 0; background-color: #fff1f2;">
            Error parsing template: ${e instanceof Error ? e.message : String(e)}
          </body>
        </html>
      `;
        }
      } else {
        // Plain custom HTML (no Smarty logic): render exactly what was written so
        // the preview reflects the actual markup instead of a generic fallback.
        doc = /<body[\s>]/i.test(htmlLayout)
          ? htmlLayout
          : `<!doctype html><html><head><meta charset="utf-8"><style>${DEFAULT_PREVIEW_CSS}</style></head><body>${htmlLayout}</body></html>`;
      }
    }
    return withPreviewCanvas(doc, theme);
  }, [htmlLayout, layoutType, sections, theme, templateName, newFields]);

  const addField = () => {
    if (fieldInput && !newFields.includes(fieldInput)) {
      setNewFields([...newFields, fieldInput]);
      setFieldInput('');
    }
  };
  const removeField = (f: string) => setNewFields(newFields.filter(x => x !== f));

  const openCreate = () => {
    setEditingTpl(null);
    setNewFields(['Subject', 'Recommendation', 'Fiscal Impact']);
    setIsEditing(true);
  };

  const openEdit = (t: Template) => {
    setEditingTpl(t);
    setNewFields(t.fields);
    setIsEditing(true);
  };

  // Populate the form once it is mounted (entering edit mode), to avoid the
  // "useForm not connected" warning that fires when setting fields too early.
  useEffect(() => {
    if (!isEditing) return;
    setHtmlEditMode('visual');
    if (editingTpl) {
      setTemplateName(editingTpl.name || '');
      form.setFieldsValue({
        name: editingTpl.name,
        description: editingTpl.description,
        departmentId: editingTpl.departmentId,
        status: editingTpl.status,
      });
      const parsedSections = editingTpl.html_layout ? htmlToSections(editingTpl.html_layout) : null;
      if (parsedSections) {
        setSections(parsedSections);
        setExpandedKeys([]);
        setLayoutType('sections');
        setHtmlLayout(editingTpl.html_layout || '');
      } else {
        setSections([]);
        setLayoutType(editingTpl.html_layout ? 'html' : 'fields');
        setHtmlLayout(editingTpl.html_layout || '');
      }
    } else {
      setTemplateName('');
      form.resetFields();
      setLayoutType('fields');
      setHtmlLayout('');
      setSections([]);
      setExpandedKeys([]);
    }
  }, [isEditing, editingTpl, form]);

  const handleSaveTemplate = async (values: { name: string; description: string; departmentId: string; status?: Template['status'] }) => {
    setSaving(true);
    // Use the ref to completely bypass React state batching and closure staleness.
    // This ensures any final keystroke made right before clicking save is captured.
    const finalLayout =
      layoutType === 'html'
        // If the Custom HTML is still recognisable agenda markup, persist it with a
        // fresh SECTIONS snapshot so it reloads as a section-built template WITH the
        // edits. Otherwise save the raw HTML as-is (genuinely custom template).
        ? (() => { const p = parseSectionMarkup(htmlLayout); return p && p.length ? sectionsToHtml(p) : htmlLayout; })()
      : layoutType === 'sections' ? sectionsToHtml(latestSectionsRef.current)
      : null;
    try {
      if (editingTpl) {
        await templatesApi.update(Number(editingTpl.id), {
          name: values.name,
          description: values.description,
          fields: newFields,
          html_layout: finalLayout,
          status: values.status || editingTpl.status,
        });
        message.success('Template updated');
      } else {
        await templatesApi.create({
          name: values.name,
          description: values.description,
          department_id: Number(values.departmentId),
          fields: newFields,
          html_layout: finalLayout,
        });
        message.success('Template created');
      }
      setIsEditing(false);
      form.resetFields();
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (t: Template) => {
    try {
      await templatesApi.update(Number(t.id), { status: t.status === 'Active' ? 'Inactive' : 'Active' });
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to update status');
    }
  };

  const handleDelete = async (t: Template) => {
    try {
      await templatesApi.remove(Number(t.id));
      message.success('Template deleted');
      await refreshData();
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Failed to delete template');
    }
  };

  const sectionCountOf = (t: Template): number | null => {
    const s = t.html_layout ? htmlToSections(t.html_layout) : null;
    return s ? s.length : null;
  };
  const layoutLabel = (t: Template): string => {
    const sc = sectionCountOf(t);
    if (sc !== null) return `${sc} section${sc === 1 ? '' : 's'}`;
    if (t.html_layout) return 'HTML Layout';
    return `${t.fields.length} blocks`;
  };
  // Colour carries the layout KIND, so the card grid stays scannable without a
  // separate "Sections"/"HTML" tag competing with the name for header width.
  const layoutTone = (t: Template): string => {
    if (sectionCountOf(t) !== null) return 'text-blue-600 dark:text-blue-400';
    if (t.html_layout) return 'text-purple-600 dark:text-purple-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  // Name column of the list view. The column is the slot; the inner max width is
  // what actually truncates, and is kept narrower to leave room for the icon.
  const NAME_COL_W = 360;
  const NAME_CELL_W = 292;

  // One implementation of the row controls for the table and its mobile cards.
  const templateRowActions = (record: Template) => (
    <Space>
      <Button type="text" icon={<EditOutlined />} onClick={() => openEdit(record)} title="Edit" />
      <Popconfirm title="Delete this template?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => handleDelete(record)}>
        <Button type="text" danger icon={<DeleteOutlined />} title="Delete" />
      </Popconfirm>
    </Space>
  );

  const tableColumns = [
    {
      title: 'Template Name',
      dataIndex: 'name',
      key: 'name',
      width: NAME_COL_W,
      render: (text: string, record: Template) => (
        // Name and description each stay on one line, cut with an ellipsis and
        // carrying the full text as a tooltip. A description is a paragraph, and
        // rendered whole it set the row's height and the column's width — so rows
        // came out different heights and every column beside them drifted out of
        // line. The explicit max width does the cutting rather than the column
        // width alone, which the browser is free to widen to fit the content.
        <Space align="start" size={8}>
          <FileTextOutlined className="text-indigo-500 text-lg mt-0.5" />
          <div className="min-w-0" style={{ maxWidth: NAME_CELL_W }}>
            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={text}>
              {text}
            </div>
            {record.description && (
              <div
                className="text-xs text-slate-500 dark:text-slate-400 truncate"
                title={record.description}
              >
                {record.description}
              </div>
            )}
          </div>
        </Space>
      )
    },
    { title: 'Department', dataIndex: 'departmentName', key: 'departmentName' },
    {
      title: 'Fields',
      dataIndex: 'fields',
      key: 'fields',
      render: (fields: string[]) => <span className="font-semibold">{fields.length} blocks</span>
    },
    {
      title: 'Created By',
      dataIndex: 'createdBy',
      key: 'createdBy',
      render: (text: string) => (
        <span className="text-slate-600 dark:text-slate-400 text-xs"><UserOutlined className="mr-1" /> {text}</span>
      )
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (status: Template['status'], record: Template) => (
        <Tag 
          color={status === 'Active' ? 'green' : 'red'} 
          className={isAdmin ? "cursor-pointer" : ""} 
          onClick={() => isAdmin && toggleStatus(record)}
        >
          {status}
        </Tag>
      )
    },
    {
      title: 'Last Modified',
      dataIndex: 'lastModified',
      key: 'lastModified',
      render: (text: string) => (
        <span className="text-slate-500 dark:text-slate-400 text-xs"><CalendarOutlined className="mr-1" /> {text}</span>
      )
    },
    ...(isAdmin ? [
      {
        title: 'Actions',
        key: 'actions',
        width: 110,
        render: (_: unknown, record: Template) => templateRowActions(record)
      }
    ] : [])
  ];

  if (isEditing) {
    return (
      <div className="space-y-6 animate-fadeIn">
        <div className="flex items-center justify-between">
          <Button icon={<ArrowLeftOutlined />} onClick={() => setIsEditing(false)}>
            Back to Template Library
          </Button>
          <h2 className="text-lg font-bold m-0 text-slate-800 dark:text-slate-200">
            {editingTpl ? 'Edit Agenda Template' : 'Construct Agenda Template'}
          </h2>
        </div>

        <Row gutter={[16, 16]}>
          <Col span={24}>
            <Card
              title="Template Configurations"
              variant="borderless"
              className="shadow-sm"
              extra={<Button type="primary" ghost icon={<FullscreenOutlined />} onClick={() => setPreviewFullscreen(true)}>Preview</Button>}
            >
              <Form
                form={form}
                layout="vertical"
                onFinish={handleSaveTemplate}
                onValuesChange={(changed) => { if ('name' in changed) setTemplateName(changed.name || ''); }}
              >
                <Form.Item name="name" label="Template Name" rules={[{ required: true, message: 'Please enter template name' }]}>
                  <Input placeholder="e.g. Municipal Zoning Ordinance" />
                </Form.Item>
                <Form.Item name="description" label="Description" rules={[{ required: true, message: 'Please enter description' }]}>
                  <Input placeholder="Briefly describe the usage case of this layout" />
                </Form.Item>
                <Row gutter={16}>
                  <Col span={editingTpl ? 12 : 24}>
                    <Form.Item name="departmentId" label="Associated Department" rules={[{ required: true, message: 'Select associated department' }]}>
                      <Select placeholder="Choose Department" disabled={!!editingTpl}
                        options={departments.map(d => ({ value: d.id, label: d.name }))} />
                    </Form.Item>
                  </Col>
                  {editingTpl && (
                    <Col span={12}>
                      <Form.Item name="status" label="Status">
                        <Select options={[{ value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }]} />
                      </Form.Item>
                    </Col>
                  )}
                </Row>

                <Form.Item label="Template Layout Mode">
                  <Radio.Group value={layoutType} onChange={e => changeLayoutMode(e.target.value)} buttonStyle="solid" className="w-full">
                    <Radio.Button value="fields" className="w-1/3 text-center">Block Fields</Radio.Button>
                    <Radio.Button value="sections" className="w-1/3 text-center">Sections</Radio.Button>
                    <Radio.Button value="html" className="w-1/3 text-center">Custom HTML</Radio.Button>
                  </Radio.Group>
                </Form.Item>

                {layoutType === 'fields' && (
                  <>
                    <Divider titlePlacement="left">Dynamic Content Blocks</Divider>
                    <div className="space-y-4">
                      <p className="text-slate-500 dark:text-slate-400 text-sm">Add the required metadata fields and rich text blocks that creators must complete for this template.</p>
                      <div className="flex gap-2">
                        <Input
                          placeholder="Add Block Title (e.g. Legal Authority, Environmental Impact)"
                          value={fieldInput}
                          onChange={(e) => setFieldInput(e.target.value)}
                          onPressEnter={(e) => { e.preventDefault(); addField(); }}
                        />
                        <Button type="dashed" onClick={addField} icon={<PlusOutlined />}>Add</Button>
                      </div>
                      <div className="flex flex-wrap gap-2 pt-2">
                        {newFields.map(f => (
                          <Tag key={f} color="blue" closable onClose={() => removeField(f)} className="py-1 px-3 text-sm flex items-center gap-1 rounded">
                            {f}
                          </Tag>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {layoutType === 'sections' && (
                  <>
                    <Divider titlePlacement="left">Agenda Sections</Divider>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <p className="text-slate-500 dark:text-slate-400 text-sm m-0">
                          Drag the <HolderOutlined /> handle to reorder — the order sets how pages appear in the PDF. Each section has a heading, standard text, and can be auto-lettered (A, B, C…).
                        </p>
                        <Space size={6} wrap>
                          {sections.length === 0 ? (
                            <Button size="small" type="primary" ghost onClick={loadAdelantoDefault}>Load Adelanto Council template</Button>
                          ) : (
                            <Popconfirm title="Replace all current sections with the Adelanto Council template?" okText="Replace" onConfirm={loadAdelantoDefault}>
                              <Button size="small">Load Adelanto template</Button>
                            </Popconfirm>
                          )}
                          {sections.length > 0 && (
                            <Button size="small" onClick={toggleExpandAll}>
                              {allExpanded ? 'Collapse all' : 'Expand all'} sections
                            </Button>
                          )}
                        </Space>
                      </div>

                      {sections.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-slate-400 dark:text-slate-500 text-sm">
                          No sections yet. Add an agenda section or a header block below.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {sections.map((s, i) => {
                            const open = expandedKeys.includes(s.id);
                            const isHeader = s.kind === 'header';
                            return (
                              <div
                                key={s.id}
                                onDragOver={(e) => { if (dragIndex !== null) { e.preventDefault(); setOverIndex(i); } }}
                                onDrop={(e) => { e.preventDefault(); if (dragIndex !== null) reorderSections(dragIndex, i); setDragIndex(null); setOverIndex(null); }}
                                className={`rounded-lg border transition-all ${
                                  overIndex === i && dragIndex !== null && dragIndex !== i
                                    ? 'border-indigo-400 ring-2 ring-indigo-200 dark:ring-indigo-500/30'
                                    : 'border-slate-200 dark:border-slate-700'
                                } ${dragIndex === i ? 'opacity-50' : ''}`}
                              >
                                <div
                                  draggable
                                  onDragStart={() => setDragIndex(i)}
                                  onDragEnd={() => { setDragIndex(null); setOverIndex(null); }}
                                  className="flex items-center gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-800/50 rounded-t-lg cursor-move"
                                >
                                  <HolderOutlined className="text-slate-400 dark:text-slate-500" />
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(s.id)}
                                    className="flex-1 flex items-center gap-2 text-left font-semibold text-slate-800 dark:text-slate-200 min-w-0"
                                  >
                                    {open ? <DownOutlined className="text-[10px] text-slate-400" /> : <RightOutlined className="text-[10px] text-slate-400" />}
                                    <span className="truncate">
                                      {isHeader ? '' : letterMap[s.id] ? `${letterMap[s.id]}. ` : ''}{s.title || (isHeader ? 'Header block' : 'Untitled Section')}
                                    </span>
                                    {isHeader
                                      ? <Tag className="!text-[10px]" color={s.running ? 'red' : 'purple'}>{s.running ? 'Running header' : 'Header'}</Tag>
                                      : !s.numbered && <Tag className="!text-[10px]" color="default">unlettered</Tag>}
                                  </button>
                                  <span className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                                    <Popconfirm title="Delete this section?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => removeSection(s.id)}>
                                      <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                                    </Popconfirm>
                                  </span>
                                </div>

                                {open && (
                                  <div className="p-3 space-y-3">
                                    {isHeader ? (
                                      <>
                                        <div>
                                          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 block mb-1">Header HTML</label>
                                          <Input.TextArea
                                            rows={6}
                                            value={s.body}
                                            onChange={(e) => updateSection(s.id, { body: e.target.value })}
                                            className="font-mono text-xs"
                                            placeholder="Paste the logo/header/footer HTML, or the red running label…"
                                          />
                                          <p className="text-[11px] text-slate-400 dark:text-slate-400 mt-1">Rendered as-is. Supports placeholders like {"{$MonthName} {$Day}, {$Year}"}.</p>
                                        </div>
                                        <Checkbox checked={!!s.running} onChange={(e) => updateSection(s.id, { running: e.target.checked })}>
                                          Repeat on every page (running header/footer)
                                        </Checkbox>
                                        {!s.running && (
                                          <div>
                                            <Checkbox checked={!!s.newPage} onChange={(e) => updateSection(s.id, { newPage: e.target.checked })}>
                                              Start on a new page
                                            </Checkbox>
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <div>
                                          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 block mb-1">Section Heading</label>
                                          <Input
                                            value={s.title}
                                            // Section headings are shown in ALL CAPS everywhere (the section list and
                                            // the rendered PDF), so store them uppercase for a consistent style —
                                            // new headings then match the built-in ones (RULES OF DECORUM, etc.).
                                            onChange={(e) => updateSection(s.id, { title: e.target.value.toUpperCase() })}
                                            placeholder="e.g. CALL TO ORDER — REGULAR MEETING"
                                          />
                                        </div>
                                        <div>
                                          <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 block mb-1">Standard Text</label>
                                          <RichTextEditor
                                            key={s.id}
                                            css={DEFAULT_PREVIEW_CSS}
                                            value={s.body}
                                            onChange={(body) => updateSection(s.id, { body })}
                                          />
                                        </div>
                                        <Checkbox checked={s.numbered} onChange={(e) => updateSection(s.id, { numbered: e.target.checked })}>
                                          Automatically assign sequential section identifiers based on the selected numbering style.
                                        </Checkbox>
                                        <div>
                                          <Checkbox checked={!!s.newPage} onChange={(e) => updateSection(s.id, { newPage: e.target.checked })}>
                                            Start on a new page
                                          </Checkbox>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex gap-2">
                        <Button type="dashed" block icon={<PlusOutlined />} onClick={addSection}>Add Section</Button>
                        <Button type="dashed" block icon={<PlusOutlined />} onClick={addHeaderSection}>Add Header / Running Label</Button>
                      </div>
                    </div>
                  </>
                )}

                {layoutType === 'html' && (
                  <>
                    <Divider titlePlacement="left">Custom Layout — edit visually or in HTML</Divider>
                    <p className="text-slate-500 dark:text-slate-400 text-sm">
                      Build the whole agenda layout yourself. Use the <b>Visual</b> tab to type and format like a document, the <b>HTML</b> tab for the raw code (tables, placeholders, and styling), and <b>Preview</b> to see the finished page — best when you need precise control over the exact look.
                    </p>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <Segmented
                          size="small"
                          value={htmlEditMode}
                          onChange={(v) => setHtmlEditMode(v as 'visual' | 'html')}
                          options={[
                            { label: 'Visual', value: 'visual' },
                            { label: 'HTML', value: 'html' },
                          ]}
                        />
                        {/* Preview is via the single "Preview" button in the card header
                            (top-right), consistent with the other layout modes. */}
                      </div>

                      {htmlEditMode === 'visual' && (() => {
                        const { css: tplCss, body: visualBody } = stripChrome(htmlLayout);
                        const complex = /<table|\{if|\{else|\{\$|\{\//i.test(visualBody);
                        return (
                          <>
                            {complex && (
                              <Alert
                                type="warning"
                                showIcon
                                className="text-xs"
                                title="This layout has advanced formatting (like tables) that the Visual editor may not keep exactly. To edit those parts safely, switch to the HTML tab."
                              />
                            )}
                            <RichTextEditor
                              key={`visual-${htmlLayout.slice(0, 40)}`}
                              css={`${DEFAULT_PREVIEW_CSS}\n${tplCss}`}
                              value={visualBody}
                              onChange={(body) => setHtmlLayout(recombineChrome(tplCss, body))}
                            />
                            <p className="text-[11px] text-slate-400 dark:text-slate-400">
                              You’re editing the content the way it appears — just type and format with the toolbar, no HTML needed.
                            </p>
                          </>
                        );
                      })()}

                      {htmlEditMode === 'html' && (
                        <>
                          <p className="text-slate-500 dark:text-slate-400 text-xs">
                            Placeholders:
                            <code className="mx-1 px-1 py-0.5 bg-slate-100 rounded text-rose-500 font-mono">{"{$AgendaTitle}"}</code>,
                            <code className="mx-1 px-1 py-0.5 bg-slate-100 rounded text-rose-500 font-mono">{"{$Description}"}</code>,
                            <code className="mx-1 px-1 py-0.5 bg-slate-100 rounded text-rose-500 font-mono">{"{$MonthName}"}</code>,
                            <code className="mx-1 px-1 py-0.5 bg-slate-100 rounded text-rose-500 font-mono">{"{$Day}"}</code>,
                            <code className="mx-1 px-1 py-0.5 bg-slate-100 rounded text-rose-500 font-mono">{"{$Year}"}</code>,
                            <code className="mx-1 px-1 py-0.5 bg-slate-100 rounded text-rose-500 font-mono">{"{$CurrentItem.linkedtitle|nl2br}"}</code>.
                          </p>
                          <Input.TextArea
                            rows={16}
                            value={htmlLayout}
                            onChange={e => setHtmlLayout(e.target.value)}
                            placeholder="<!-- Write custom HTML layout here -->"
                            className="font-mono text-xs bg-slate-900 text-emerald-400 border-slate-800 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-lg p-3"
                            // Force the dark editor theme in every state. antd's outlined-input
                            // focus/hover rules otherwise re-assert the light background; an inline
                            // style outranks those class-based rules so it stays dark on focus.
                            style={{ backgroundColor: '#0f172a', color: '#34d399' }}
                          />
                        </>
                      )}

                    </div>
                  </>
                )}

                <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                  <Button onClick={() => setIsEditing(false)}>Cancel</Button>
                  <Button type="primary" htmlType="submit" loading={saving}>{editingTpl ? 'Save Changes' : 'Save Template'}</Button>
                </div>
              </Form>
            </Card>
          </Col>
        </Row>

        {/* Full-screen rendered preview */}
        <Modal
          open={previewFullscreen}
          onCancel={() => setPreviewFullscreen(false)}
          footer={null}
          width="92vw"
          centered
          title="Template Preview"
          styles={{ body: { padding: 0, height: '82vh' } }}
        >
          <div className="w-full h-full bg-white dark:bg-slate-900 rounded-b-lg overflow-hidden">
            <iframe
              key={htmlPreview.length + 'fs'}
              title="Template Preview Fullscreen"
              srcDoc={htmlPreview}
              className="w-full h-full border-none"
            />
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold m-0 text-slate-800 dark:text-slate-100">Legislative Templates Library</h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm m-0">Standardize municipal formats, agenda structures, and legal definitions.</p>
        </div>
        <div className="flex items-center gap-2">
          <Radio.Group value={viewMode} onChange={e => setViewMode(e.target.value)} buttonStyle="solid">
            <Radio.Button value="card"><AppstoreOutlined /></Radio.Button>
            <Radio.Button value="table"><UnorderedListOutlined /></Radio.Button>
          </Radio.Group>
          {isAdmin && (
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Create Template</Button>
          )}
        </div>
      </div>

      {viewMode === 'table' ? (
        <Card variant="borderless" className="shadow-sm">
          <ResponsiveTable<Template>
            columns={tableColumns}
            dataSource={templates}
            rowKey="id"
            pageSize={10}
            scrollX={1000}
            emptyText="No templates yet."
            renderCard={(t) => (
              <>
                <div className="flex items-start gap-3">
                  <FileTextOutlined className="text-indigo-500 text-lg shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-800 dark:text-slate-200 break-words">{t.name}</div>
                    {/* Two lines on a phone card rather than the row's one: at this
                        width a single line shows almost nothing. Still ends in an
                        ellipsis, and still keeps every card the same height. */}
                    {t.description && (
                      <div
                        className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2"
                        title={t.description}
                      >
                        {t.description}
                      </div>
                    )}
                  </div>
                  <Tag
                    color={t.status === 'Active' ? 'green' : 'red'}
                    className={`!mr-0 shrink-0 ${isAdmin ? 'cursor-pointer' : ''}`}
                    onClick={() => isAdmin && toggleStatus(t)}
                  >
                    {t.status}
                  </Tag>
                </div>
                <div className="mt-2 space-y-1">
                  <CardField label="Dept">{t.departmentName}</CardField>
                  <CardField label="Blocks">{t.fields.length}</CardField>
                  <CardField label="By"><UserOutlined className="mr-1" />{t.createdBy}</CardField>
                  <CardField label="Edited"><CalendarOutlined className="mr-1" />{t.lastModified}</CardField>
                </div>
                {isAdmin && <div className="mt-1 -ml-1.5">{templateRowActions(t)}</div>}
              </>
            )}
          />
        </Card>
      ) : (
        // Every tile is the same size: the Col is a flex box and the Card fills it,
        // so all cards in a row share the tallest one's height. Inside, the header
        // never wraps and the body is a fixed block, so widths and heights match.
        <Row gutter={[16, 16]} align="stretch">
          {templates.map(t => (
            <Col key={t.id} xs={24} sm={12} lg={6} className="flex">
              <Card
                className="w-full h-full flex flex-col hover:-translate-y-1 transition-all duration-300 shadow-sm hover:shadow-md"
                styles={{ body: { flex: 1, display: 'flex', flexDirection: 'column', padding: 16 } }}
                // title + extra (rather than one packed div) lets antd's own head
                // flexbox do the work: the name takes the slack and truncates, the
                // status tag keeps its natural width and never wraps below.
                title={<span className="block truncate font-semibold text-sm" title={t.name}>{t.name}</span>}
                extra={
                  <Tag
                    color={t.status === 'Active' ? 'green' : 'red'}
                    className={`!mr-0 ${isAdmin ? 'cursor-pointer' : ''}`}
                    onClick={() => isAdmin && toggleStatus(t)}
                  >
                    {t.status}
                  </Tag>
                }
              >
                {/* Three lines tall whether the text fills them or not, so the meta
                    block below starts on the same baseline on every card. */}
                <div className="text-slate-500 dark:text-slate-400 text-xs leading-relaxed line-clamp-3 min-h-[3.65rem]">
                  {t.description || <span className="italic text-slate-400 dark:text-slate-600">No description</span>}
                </div>

                {/* mt-auto pins this to the bottom of the body, so the footers line
                    up across a row even when descriptions are different lengths. */}
                <div className="mt-auto pt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 min-w-0">
                    <ApartmentOutlined className="text-slate-400 shrink-0" />
                    <span className="truncate" title={t.departmentName}>{t.departmentName}</span>
                  </div>
                  {/* A flex row instead of antd's `actions`: that prop splits the
                      footer into equal-width <li>s, so "16 sections" only got a third
                      of the card and wrapped onto a second line. Here the label takes
                      the leftover width on ONE line and the buttons stay pinned right;
                      the fixed height keeps admin and read-only cards identical. */}
                  <div className="mt-2.5 pt-2.5 h-9 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap min-w-0 ${layoutTone(t)}`}>
                      <FileTextOutlined className="shrink-0" />
                      <span className="truncate">{layoutLabel(t)}</span>
                    </span>
                    {isAdmin && (
                      <span className="flex items-center shrink-0">
                        <Button type="text" size="small" icon={<EditOutlined />} title="Edit template" onClick={() => openEdit(t)} />
                        <Popconfirm title="Delete template?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => handleDelete(t)}>
                          <Button type="text" size="small" danger icon={<DeleteOutlined />} title="Delete template" />
                        </Popconfirm>
                      </span>
                    )}
                  </div>
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      )}
    </div>
  );
};
