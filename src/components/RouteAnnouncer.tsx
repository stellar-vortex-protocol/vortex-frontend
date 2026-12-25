"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useAnnounce } from "@/components/Announcer";

const MAIN_CONTENT_ID = "main-content";

/** How long to wait for the new page's <title> before announcing the current one. */
const TITLE_TIMEOUT_MS = 1000;

/**
 * Makes client-side navigations perceivable to keyboard and screen reader users.
 *
 * When the pathname changes, focus moves to the main landmark and the new page
 * title is announced through the shared polite live region. The initial load is
 * left alone, as are query-string-only updates (filters, sorting, tabs).
 *
 * Mounted once in the root layout, inside `AnnouncerProvider`.
 */
export function RouteAnnouncer(): null {
  const pathname = usePathname();
  const announce = useAnnounce();
  const lastPathname = useRef(pathname);
  const lastTitle = useRef<string | null>(null);

  useEffect(() => {
    if (lastTitle.current === null) lastTitle.current = document.title;
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;

    // The router owns scrolling (top on push, restored on back/forward).
    document.getElementById(MAIN_CONTENT_ID)?.focus({ preventScroll: true });

    const announceTitle = () => {
      observer.disconnect();
      clearTimeout(timer);
      lastTitle.current = document.title;
      announce(document.title, { source: "route", throttleMs: 0 });
    };

    // Metadata can stream in after the pathname changes, so wait for the title
    // to change. The timeout covers pages that share the previous page's title.
    const observer = new MutationObserver(() => {
      if (document.title && document.title !== lastTitle.current) announceTitle();
    });
    const timer = setTimeout(announceTitle, TITLE_TIMEOUT_MS);

    if (document.title && document.title !== lastTitle.current) {
      announceTitle();
    } else {
      observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    }

    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [pathname, announce]);

  return null;
}
