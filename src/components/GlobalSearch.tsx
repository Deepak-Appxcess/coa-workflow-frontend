"use client";

import React from 'react';
import { AutoComplete, Input, Spin, Tag, Empty } from 'antd';
import {
  SearchOutlined,
  FileTextOutlined,
  CalendarOutlined,
  FileDoneOutlined,
  BranchesOutlined,
  ApartmentOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useApp, ModuleType } from '../context/AppContext';
import { searchApi, ApiSearchHit, SearchEntity } from '../lib/services';

// How each result type is labelled, iconified, and where selecting it navigates.
const ENTITY_META: Record<
  SearchEntity,
  { label: string; module: ModuleType; icon: React.ReactNode }
> = {
  agenda: { label: 'Agenda Items', module: 'agenda', icon: <FileTextOutlined /> },
  meeting: { label: 'Meetings', module: 'meetings', icon: <CalendarOutlined /> },
  template: { label: 'Templates', module: 'templates', icon: <FileDoneOutlined /> },
  workflow: { label: 'Workflows', module: 'workflows', icon: <BranchesOutlined /> },
  department: { label: 'Departments', module: 'departments', icon: <ApartmentOutlined /> },
  user: { label: 'Members', module: 'members', icon: <TeamOutlined /> },
};

// Backend requires q >= 2 chars; don't waste a request below that.
const MIN_QUERY = 2;
const DEBOUNCE_MS = 250;

/**
 * @param onNavigate Called once a result has been opened. The phone header hosts
 *   this field in a sheet, which has to close itself when the search is done —
 *   otherwise it stays over the page it just navigated to.
 */
export function GlobalSearch({ onNavigate }: { onNavigate?: () => void } = {}) {
  const {
    theme,
    setActiveModule,
    setSelectedAgendaIdForReview,
    setSelectedDeptIdForDetail,
    setSelectedWorkflowIdForDesign,
  } = useApp();

  const [term, setTerm] = React.useState('');
  const [hits, setHits] = React.useState<ApiSearchHit[]>([]);
  const [counts, setCounts] = React.useState<Partial<Record<SearchEntity, number>>>({});
  const [loading, setLoading] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  // Ref lives on AutoComplete rather than the child Input: antd clones the
  // child, and React 19 warns when a cloned element's `ref` is read.
  const searchRef = React.useRef<React.ComponentRef<typeof AutoComplete>>(null);
  // Identifies the newest request so a slow earlier one cannot overwrite it.
  const reqId = React.useRef(0);

  const query = term.trim();
  const isSearching = query.length >= MIN_QUERY;

  // Debounced fetch. Every setState happens inside the timer callback rather
  // than synchronously in the effect body, which would cascade renders.
  React.useEffect(() => {
    if (query.length < MIN_QUERY) return;

    const id = ++reqId.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchApi.global(query, { limit: 5 });
        if (reqId.current !== id) return;
        setHits(res.items);
        setCounts(res.counts);
      } catch {
        if (reqId.current === id) {
          setHits([]);
          setCounts({});
        }
      } finally {
        if (reqId.current === id) setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query]);

  // Results for a since-cleared box stay in state but are never rendered,
  // which avoids clearing them synchronously in the effect above.
  const visibleHits = React.useMemo(() => (isSearching ? hits : []), [isSearching, hits]);

  // Ctrl/Cmd+K focuses the bar from anywhere in the console.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const goTo = (hit: ApiSearchHit) => {
    // Clear every drilldown first so a stale one from a previous module does
    // not leak into the view we are about to open.
    setSelectedAgendaIdForReview(null);
    setSelectedDeptIdForDetail(null);
    setSelectedWorkflowIdForDesign(null);

    if (hit.type === 'agenda') setSelectedAgendaIdForReview(String(hit.id));
    if (hit.type === 'department') setSelectedDeptIdForDetail(String(hit.id));
    if (hit.type === 'workflow') setSelectedWorkflowIdForDesign(String(hit.id));

    setActiveModule(ENTITY_META[hit.type].module);
    setTerm('');
    setOpen(false);
    searchRef.current?.blur();
    onNavigate?.();
  };

  // Group hits by type, preserving the backend's ordering within each group.
  const options = React.useMemo(() => {
    const byType = new Map<SearchEntity, ApiSearchHit[]>();
    visibleHits.forEach(h => {
      const list = byType.get(h.type) ?? [];
      list.push(h);
      byType.set(h.type, list);
    });

    return Array.from(byType.entries()).map(([type, list]) => {
      const meta = ENTITY_META[type];
      const total = counts[type] ?? list.length;
      return {
        label: (
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1.5">
              {meta.icon}
              {meta.label}
            </span>
            {/* Surface the true total when more matches exist than we show. */}
            {total > list.length && <span className="normal-case">{list.length} of {total}</span>}
          </div>
        ),
        options: list.map(hit => ({
          value: `${hit.type}:${hit.id}`,
          hit,
          label: (
            <div className="flex items-center justify-between gap-3 py-0.5">
              <div className="min-w-0">
                <div className="truncate text-sm text-slate-800 dark:text-slate-100">{hit.title}</div>
                {(hit.subtitle || hit.department) && (
                  <div className="truncate text-xs text-slate-400">
                    {hit.subtitle || hit.department}
                  </div>
                )}
              </div>
              {hit.status && (
                <Tag className="m-0 shrink-0" color="blue">
                  {hit.status}
                </Tag>
              )}
            </div>
          ),
        })),
      };
    });
  }, [visibleHits, counts]);

  const showEmpty = isSearching && !loading && visibleHits.length === 0;

  return (
    <AutoComplete
      ref={searchRef}
      open={open}
      onOpenChange={setOpen}
      options={options}
      value={term}
      onChange={setTerm}
      onSelect={(_value, option) => {
        const hit = (option as unknown as { hit?: ApiSearchHit }).hit;
        if (hit) goTo(hit);
      }}
      // Results are already filtered server-side, so never filter them again here.
      filterOption={false}
      popupMatchSelectWidth={420}
      notFoundContent={
        loading ? (
          <div className="py-4 text-center">
            <Spin size="small" />
          </div>
        ) : showEmpty ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={<span className="text-xs text-slate-400">No matches for &quot;{query}&quot;</span>}
          />
        ) : null
      }
      className="w-full"
      // antd's Layout.Header sets `line-height: 64px`, which cascades into the
      // control and stretches it to the full header height. Pin the line-height
      // and the control height so the field renders at its normal size.
      style={{ lineHeight: 'normal' }}
    >
      <Input
        allowClear
        size="middle"
        style={{ height: 36, lineHeight: 'normal' }}
        prefix={<SearchOutlined className="text-slate-400" />}
        suffix={
          loading ? (
            <Spin size="small" />
          ) : (
            <span className="hidden lg:inline text-[10px] leading-none px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-600 text-slate-400">
              Ctrl K
            </span>
          )
        }
        placeholder="Search agendas, meetings, templates..."
        className={theme === 'dark' ? 'bg-slate-900' : ''}
      />
    </AutoComplete>
  );
}
