"use client";

import React, { useState } from "react";
import { Table, Card, Empty, Pagination } from "antd";
import type { TableProps } from "antd";

/**
 * A data table that becomes a list of cards on small screens.
 *
 * A grid of five or six columns has no readable form on a phone: squeezed, every
 * column becomes a sliver; scrolled sideways, the reader loses the row they were
 * reading. So below `md` each record is drawn as a card instead — the caller
 * supplies that card's contents, because only it knows which fields matter most.
 *
 * Both views are rendered and one is hidden by CSS rather than switching on a
 * breakpoint in JS. That keeps rotating a phone instant, and avoids a first
 * render that has to guess the viewport before hydration.
 */

type RowKey<T> = Extract<keyof T, string> | ((row: T) => React.Key);

export type ResponsiveTableProps<T> = {
  columns: TableProps<T>["columns"];
  dataSource: T[];
  rowKey: RowKey<T>;
  /** The card body for one record. Chrome (Card, spacing) is supplied here. */
  renderCard: (row: T) => React.ReactNode;
  loading?: boolean;
  /** Rows per page in both views; 0 turns pagination off. */
  pageSize?: number;
  /** Width below which the desktop table scrolls instead of squeezing. */
  scrollX?: number;
  emptyText?: React.ReactNode;
  onChange?: TableProps<T>["onChange"];
  size?: TableProps<T>["size"];
  /** Extra classes for the desktop table only. */
  tableClassName?: string;
  /** How many placeholder rows/cards to shimmer while loading. */
  skeletonRows?: number;
};

export function ResponsiveTable<T extends object>({
  columns,
  dataSource,
  rowKey,
  renderCard,
  loading,
  pageSize = 10,
  scrollX,
  emptyText,
  onChange,
  size,
  tableClassName = "",
  skeletonRows = 6,
}: ResponsiveTableProps<T>) {
  // Held here so the table and the cards stay on the same page when the viewport
  // crosses the breakpoint — a rotate must not silently move you elsewhere.
  const [page, setPage] = useState(1);

  // Clamped while rendering rather than corrected afterwards in an effect:
  // filtering down to fewer records than the current page holds would otherwise
  // leave the reader on an empty page. The raw `page` is kept, so clearing the
  // filter returns them to where they were.
  const lastPage = Math.max(1, Math.ceil(dataSource.length / (pageSize || 1)));
  const current = Math.min(page, lastPage);

  const pagination = pageSize
    ? {
        current,
        pageSize,
        onChange: setPage,
        size: "small" as const,
        responsive: true,
        showSizeChanger: false,
        hideOnSinglePage: true,
      }
    : (false as const);

  const locale = emptyText ? { emptyText } : undefined;

  const paginatedData = pageSize
    ? dataSource.slice((current - 1) * pageSize, current * pageSize)
    : dataSource;

  return (
    <>
      <div className="md:hidden space-y-3">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: skeletonRows }).map((_, i) => (
              <Card key={`sk-${i}`} size="small" className="w-full" styles={{ body: { padding: 12 } }}>
                <div className="flex items-center gap-3">
                  <div className="sk w-9 h-9 !rounded-full shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="sk h-3.5 w-1/2" />
                    <div className="sk h-3 w-3/4" />
                  </div>
                </div>
                <div className="sk h-3 w-2/5 mt-3" />
              </Card>
            ))}
          </div>
        ) : dataSource.length === 0 ? (
          <Empty description={emptyText || "No Data"} />
        ) : (
          <>
            <div className="space-y-2">
              {paginatedData.map((row, index) => {
                const key =
                  typeof rowKey === "function"
                    ? rowKey(row)
                    : ((row[rowKey as keyof T] as React.Key) ?? index);
                return (
                  <Card key={key} size="small" className="w-full" styles={{ body: { padding: 12 } }}>
                    {renderCard(row)}
                  </Card>
                );
              })}
            </div>
            {pagination && dataSource.length > pageSize && (
              <div className="flex justify-center pt-2">
                <Pagination
                  {...pagination}
                  total={dataSource.length}
                  onChange={(newPage) => setPage(newPage)}
                />
              </div>
            )}
          </>
        )}
      </div>

      {loading ? (
        <div className="hidden md:block space-y-2.5">
          {Array.from({ length: skeletonRows }).map((_, i) => (
            <div key={`skr-${i}`} className="sk h-12 w-full" />
          ))}
        </div>
      ) : (
        <Table
          className={`hidden md:block ${tableClassName}`.trim()}
          columns={columns}
          dataSource={dataSource}
          rowKey={rowKey}
          size={size}
          // Between md and scrollX the columns still do not fit, so the table
          // scrolls inside its own card rather than crushing every column.
          scroll={scrollX ? { x: scrollX } : undefined}
          pagination={pagination}
          locale={locale}
          onChange={onChange}
        />
      )}
    </>
  );
}

/** Label/value line used inside the cards, so every view reads the same way. */
export const CardField: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline gap-2 min-w-0">
    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 shrink-0">
      {label}
    </span>
    <span className="text-xs text-slate-600 dark:text-slate-300 min-w-0 break-words">{children}</span>
  </div>
);
