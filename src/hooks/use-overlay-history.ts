"use client";

import { useCallback, useEffect, useRef } from "react";

function withHash(hash: string) {
  const { pathname, search } = window.location;
  return `${pathname}${search}${hash}`;
}

/**
 * Gives an overlay (sheet, dialog) its own browser-history entry, so the Back button closes the
 * overlay instead of leaving the page, and closing it in the UI does not leave a stale entry.
 *
 *   open                  pushes `#<key>` on the current URL
 *   closed in the UI      pops that entry again (history.back)
 *   Back / swipe-back     the entry is gone → `onClose`
 *   page loaded on #key   (Forward/reload onto a closed overlay) the hash is removed, nothing opens
 *
 * Nested overlays use path-like keys ("cart", then "cart/clear"): Back closes only the innermost.
 * To leave the page from inside an overlay, call the returned `release()` and navigate with
 * router.replace: the overlay entry is replaced by the new page, so Back returns to the page the
 * overlay was opened on, without reopening it.
 */
export function useOverlayHistory(open: boolean, onClose: () => void, key: string): () => void {
  const pushed = useRef(false);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const hash = `#${key}`;
    if (open && !pushed.current) {
      window.history.pushState(null, "", withHash(hash));
      pushed.current = true;
    } else if (!open && pushed.current) {
      pushed.current = false;
      if (window.location.hash === hash) window.history.back();
    }
  }, [open, key]);

  useEffect(() => {
    const hash = `#${key}`;
    const parent = key.includes("/") ? `#${key.slice(0, key.lastIndexOf("/"))}` : "";
    const owns = () => window.location.hash === hash || window.location.hash.startsWith(`${hash}/`);
    // Reload / Forward onto an entry of a closed overlay: drop it instead of reopening.
    const strip = () => window.history.replaceState(window.history.state, "", withHash(parent));
    if (owns() && !pushed.current) strip();
    const onPop = () => {
      if (pushed.current && !owns()) {
        pushed.current = false;
        close.current();
      } else if (!pushed.current && window.location.hash === hash) {
        strip();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [key]);

  /** Forget the entry without popping it (the caller replaces it by navigating away). */
  return useCallback(() => {
    pushed.current = false;
  }, []);
}
