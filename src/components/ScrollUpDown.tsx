"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DownOutlined, UpOutlined } from "@ant-design/icons";

/** Distance from an edge that still counts as being at it. */
const EDGE_SLACK = 24;
/** Button diameter. */
const SIZE = 30;
/** Gap from the scroller's right edge — clears the 8px scrollbar in globals.css. */
const RAIL_GAP = 16;
/** Gap between the two buttons. */
const RAIL_GUTTER = 8;

/** The scroller's visible box in viewport coordinates. */
type Rail = { top: number; bottom: number; right: number };

/**
 * The nearest ancestor that scrolls vertically.
 *
 * The app's scroller is the `Content` element in `app/page.tsx`, not the window,
 * so `window.scrollTo` would do nothing on these screens. Walking up from the
 * button itself finds whichever element actually owns the scrollbar, which also
 * keeps this usable inside a modal or any other scrolling panel later.
 *
 * Matching on the overflow style alone — not on the current scrollHeight — means
 * the right element is found even while the page is still short, before its rows
 * have loaded.
 */
const scrollParentOf = (node: HTMLElement | null): HTMLElement => {
  for (let el = node?.parentElement ?? null; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return el;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
};

/** Where the scrollbar rail is on screen right now. */
const railOf = (scroller: HTMLElement): Rail => {
  // A document-level scroller's box is the whole document, not the visible part,
  // so its rail is the viewport instead.
  if (scroller === document.scrollingElement || scroller === document.documentElement) {
    return { top: 0, bottom: window.innerHeight, right: window.innerWidth };
  }
  const r = scroller.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, right: r.right };
};

const sameRail = (a: Rail | null, b: Rail): boolean =>
  !!a && a.top === b.top && a.bottom === b.bottom && a.right === b.right;

/**
 * One arrow on the rail. Disabled at its own end of the page, where it both fades
 * and stops taking pointer events — an overlay that is spent should not go on
 * intercepting clicks meant for the content underneath it.
 */
const RailButton: React.FC<{
  label: string;
  icon: React.ReactNode;
  disabled: boolean;
  style: React.CSSProperties;
  onClick: () => void;
}> = ({ label, icon, disabled, style, onClick }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    style={{ ...style, width: SIZE, height: SIZE }}
    className="fixed z-[900] flex items-center justify-center rounded-full text-xs
               border border-slate-200 dark:border-slate-700
               bg-white/90 dark:bg-slate-800/90 backdrop-blur
               text-slate-600 dark:text-slate-300 shadow-md
               opacity-70 hover:opacity-100 focus-visible:opacity-100
               hover:text-indigo-600 dark:hover:text-indigo-400
               hover:border-indigo-300 dark:hover:border-indigo-700
               disabled:opacity-20 disabled:pointer-events-none
               transition-all"
  >
    {icon}
  </button>
);

/**
 * Jump-to-top / jump-to-bottom, docked against the scrollbar.
 *
 * The pair rides the scroll rail rather than floating in a corner, so it reads as
 * a scroll control: up above down, hard against the track. Because that rail
 * belongs to a scrolling element and not to the window, it is positioned from
 * that element's measured box and re-measured whenever the layout moves.
 *
 * Vertically centred, not split to the two ends of the track like a classic
 * scrollbar's arrows, because both ends of this rail are already spoken for: the
 * top-right of these screens carries the page's action button (Create Department,
 * Add Member) and the bottom-right carries the table's pagination. The middle of
 * the edge is the one part that is reliably free.
 *
 * Renders nothing until there is enough to scroll, so it never becomes permanent
 * furniture on a short page, and each half fades out at its own end of the page.
 */
export const ScrollUpDown: React.FC = () => {
  const anchor = useRef<HTMLDivElement>(null);
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [rail, setRail] = useState<Rail | null>(null);
  const [{ scrollable, atTop, atBottom }, setPosition] = useState({
    scrollable: false,
    atTop: true,
    atBottom: false,
  });

  useEffect(() => {
    setScroller(scrollParentOf(anchor.current));
  }, []);

  useEffect(() => {
    if (!scroller) return;

    const sync = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      const next = {
        // A page barely taller than its frame is not worth a control.
        scrollable: max > EDGE_SLACK * 2,
        atTop: scroller.scrollTop <= EDGE_SLACK,
        atBottom: scroller.scrollTop >= max - EDGE_SLACK,
      };
      // Runs on every scroll event; returning the previous object keeps the
      // hundreds of frames where nothing changed from re-rendering the page.
      setPosition(prev =>
        prev.scrollable === next.scrollable &&
        prev.atTop === next.atTop &&
        prev.atBottom === next.atBottom
          ? prev
          : next
      );
      const nextRail = railOf(scroller);
      setRail(prev => (sameRail(prev, nextRail) ? prev : nextRail));
    };

    sync();
    scroller.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    // The rail moves when the app's chrome does — the header wraps to two rows on
    // a narrow window — and the content's own height decides whether there is
    // anything to scroll at all: rows arrive, filters open, cards expand.
    const observer = new ResizeObserver(sync);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);

    return () => {
      scroller.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      observer.disconnect();
    };
  }, [scroller]);

  const go = useCallback(
    (edge: "top" | "bottom") => {
      if (!scroller) return;
      scroller.scrollTo({
        top: edge === "top" ? 0 : scroller.scrollHeight,
        behavior: "smooth",
      });
    },
    [scroller]
  );

  return (
    // Stays mounted even when idle: it is the anchor the scroller is resolved from.
    <div ref={anchor}>
      {scrollable && rail && (() => {
        const middle = (rail.top + rail.bottom) / 2;
        const left = rail.right - SIZE - RAIL_GAP;
        const pair = (
          <>
            <RailButton
              label="Scroll to top"
              icon={<UpOutlined />}
              disabled={atTop}
              onClick={() => go("top")}
              style={{ top: middle - SIZE - RAIL_GUTTER / 2, left }}
            />
            <RailButton
              label="Scroll to bottom"
              icon={<DownOutlined />}
              disabled={atBottom}
              onClick={() => go("bottom")}
              style={{ top: middle + RAIL_GUTTER / 2, left }}
            />
          </>
        );
        // Rendered into <body>, and it has to be: every view root carries
        // `animate-fadeIn`, which ends on `transform: translateY(0)` and keeps it
        // (`forwards`). A transformed element becomes the containing block for
        // `position: fixed` descendants, so these viewport coordinates would be
        // measured from the view's own top-left instead — putting the pair off
        // past the right edge of the content area, where `overflow-x-hidden`
        // clipped them out of sight entirely.
        return createPortal(pair, document.body);
      })()}
    </div>
  );
};
