"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { Card, Button, Input, Spin, Empty, Tag, App } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined, FileTextOutlined, FilePdfOutlined, SearchOutlined } from '@ant-design/icons';
import { publicAgendaApi, publicMergeApi, ApiAgendaSummary, ApiAgendaDetail, ApiMergeSummary } from '../../lib/services';
import { buildAgendaDocument, printAgendaDocument } from '../../lib/agendaDocument';
import { ApiError } from '../../lib/api';

const formatDay = (iso: string | null): string => (iso ? iso.slice(0, 10) : '');

export default function PublicAgendaSite() {
  const { message } = App.useApp();
  const [items, setItems] = useState<ApiAgendaSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<ApiAgendaDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [merges, setMerges] = useState<ApiMergeSummary[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingList(true);
      try {
        const page = await publicAgendaApi.listPublished({ size: 100 });
        if (active) setItems(page.items);
      } catch {
        if (active) setItems([]);
      } finally {
        if (active) setLoadingList(false);
      }
    })();
    (async () => {
      try {
        const page = await publicMergeApi.listPublished();
        if (active) setMerges(page.items);
      } catch {
        if (active) setMerges([]);
      }
    })();
    return () => { active = false; };
  }, []);

  const openItem = async (id: number) => {
    setLoadingDetail(true);
    try {
      const d = await publicAgendaApi.getPublished(id);
      setDetail(d);
    } catch (err) {
      message.error(err instanceof ApiError ? err.message : 'Could not open this agenda');
    } finally {
      setLoadingDetail(false);
    }
  };

  // The complete, A–Z document for the open agenda (logo + template + content + attachments).
  const docHtml = useMemo(() => {
    if (!detail) return '';
    return buildAgendaDocument(
      {
        title: detail.title,
        content: detail.content,
        dueDate: formatDay(detail.due_date),
        departmentName: detail.department_name || '',
        attachments: (detail.attachments || []).map(a => ({ name: a.name, downloadUrl: a.download_url || undefined })),
      },
      detail.template_html_layout,
    );
  }, [detail]);

  const filtered = useMemo(
    () =>
      items.filter(i =>
        !search ||
        i.title.toLowerCase().includes(search.toLowerCase()) ||
        (i.department_name || '').toLowerCase().includes(search.toLowerCase()),
      ),
    [items, search],
  );

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Public header */}
      <header className="bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-6xl mx-auto px-5 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/label.png" alt="LRGVDC" className="h-9 object-contain" />
            <div className="hidden sm:block">
              <div className="text-sm font-bold text-slate-800 leading-tight">Public Agenda Portal</div>
              <div className="text-[11px] text-slate-400 uppercase tracking-widest">Published Records</div>
            </div>
          </div>
          {detail && (
            <Button icon={<ArrowLeftOutlined />} onClick={() => setDetail(null)}>
              All Agendas
            </Button>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 py-6">
        {detail ? (
          // ---- Full document reader ----
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h1 className="text-xl font-bold text-slate-800 m-0">{detail.title}</h1>
                <div className="text-sm text-slate-500">
                  {detail.department_name && <span>{detail.department_name}</span>}
                  {detail.published_at && <span> · Published {formatDay(detail.published_at)}</span>}
                </div>
              </div>
              <Button type="primary" icon={<DownloadOutlined />} onClick={() => printAgendaDocument(docHtml)}>
                Download PDF
              </Button>
            </div>
            <Card variant="borderless" className="shadow-sm" styles={{ body: { padding: 0 } }}>
              <iframe
                title={detail.title}
                srcDoc={docHtml}
                className="w-full border-none rounded-lg bg-white"
                style={{ height: '78vh' }}
              />
            </Card>
          </div>
        ) : (
          // ---- Published list ----
          <div className="space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-800 m-0">Published Agendas</h1>
                <p className="text-slate-500 text-sm m-0">Browse and read the full published agenda documents.</p>
              </div>
              <Input
                allowClear
                prefix={<SearchOutlined className="text-slate-400" />}
                placeholder="Search by title or department…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="max-w-xs"
              />
            </div>

            {merges.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-lg font-bold text-slate-800 m-0">Merged Agenda Packets</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {merges.map((m) => (
                    <Card
                      key={m.id}
                      hoverable
                      className="shadow-sm"
                      onClick={() => window.open(publicMergeApi.pdfUrl(m.id), '_blank')}
                    >
                      <div className="flex items-start gap-3">
                        <FilePdfOutlined className="text-rose-500 text-xl mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 leading-snug line-clamp-2">{m.title}</div>
                          <div className="mt-2 flex items-center gap-2 flex-wrap">
                            <Tag color="purple">{m.item_count} agendas</Tag>
                            <span className="text-[11px] text-slate-400">{m.meeting_date || formatDay(m.published_at)}</span>
                          </div>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {loadingList ? (
              <div className="py-24 flex justify-center"><Spin size="large" /></div>
            ) : filtered.length === 0 ? (
              <div className="py-20"><Empty description="No published agendas yet." /></div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filtered.map(item => (
                  <Card
                    key={item.id}
                    hoverable
                    className="shadow-sm"
                    onClick={() => openItem(item.id)}
                  >
                    <div className="flex items-start gap-3">
                      <FileTextOutlined className="text-indigo-500 text-xl mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 leading-snug line-clamp-2">{item.title}</div>
                        <div className="mt-2 flex items-center gap-2 flex-wrap">
                          {item.department_name && <Tag color="blue">{item.department_name}</Tag>}
                          <span className="text-[11px] text-slate-400">Published {formatDay(item.updated_at)}</span>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {loadingDetail && (
          <div className="fixed inset-0 bg-black/20 flex items-center justify-center z-50">
            <Spin size="large" />
          </div>
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-5 py-6 text-center text-xs text-slate-400">
        © {new Date().getFullYear()} LRGVDC · Public Agenda Portal
      </footer>
    </div>
  );
}
