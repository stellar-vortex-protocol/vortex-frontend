"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isValidStellarAddress } from "@/lib/stellarAddress";
import { rankByQuery } from "@/lib/commands/fuzzy";
import { getRecentCommandIds, pushRecentCommandId } from "@/lib/commands/recents";
import {
  STATIC_NAV_COMMANDS,
  getCommandOptionId,
  type StaticNavCommand,
} from "@/lib/commands/registry";

type PaletteItem = {
  id: string;
  title: string;
  hint?: string;
  keywords?: string[];
  run: () => void;
};

function isAddressLike(value: string): boolean {
  return isValidStellarAddress(value.trim());
}

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  // Static registry is hoisted at module scope (STATIC_NAV_COMMANDS) — not rebuilt per open.
  const staticItems = useMemo<PaletteItem[]>(
    () =>
      STATIC_NAV_COMMANDS.map((cmd: StaticNavCommand) => ({
        id: cmd.id,
        title: cmd.title,
        hint: cmd.href,
        keywords: cmd.keywords,
        run: () => router.push(cmd.href),
      })),
    [router],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => {
          const next = !v;
          if (next) {
            restoreFocusRef.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            // Recents are dynamic: read on each open.
            setRecentIds(getRecentCommandIds());
            setQuery("");
            setActiveIndex(0);
          } else {
            restoreFocusRef.current?.focus?.();
          }
          return next;
        });
        return;
      }
      if (e.key === "Escape") {
        setOpen((v) => {
          if (!v) return v;
          e.preventDefault();
          restoreFocusRef.current?.focus?.();
          return false;
        });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const byId = new Map(staticItems.map((i) => [i.id, i]));
      const recentItems = recentIds.map((id) => byId.get(id)).filter(Boolean) as PaletteItem[];
      const recentSet = new Set(recentItems.map((i) => i.id));
      const rest = staticItems.filter((i) => !recentSet.has(i.id));
      // Keep default order stable when no recents are present.
      return recentItems.length > 0 ? [...recentItems, ...rest] : staticItems;
    }

    const ranked = rankByQuery(staticItems, q, (i) => i.title, (i) => i.keywords ?? []);
    const out: PaletteItem[] = ranked.map((r) => r.item);

    if (isAddressLike(q)) {
      const addr = q.trim().toUpperCase();
      out.unshift({
        id: `lookup-solver-${addr}`,
        title: `Go to solver ${addr}`,
        hint: `/solve/${addr}`,
        run: () => router.push(`/solve/${addr}`),
      });
    } else if (out.length === 0) {
      out.push({
        id: `lookup-intent-${q}`,
        title: `Open intent ${q}`,
        hint: `/explore/${q}`,
        run: () => router.push(`/explore/${encodeURIComponent(q)}`),
      });
    }

    return out;
  }, [query, staticItems, recentIds, router]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  function close() {
    setOpen(false);
    restoreFocusRef.current?.focus?.();
  }

  function activate(item: PaletteItem) {
    try {
      pushRecentCommandId(item.id);
    } catch {
      // ignore storage failures
    }
    close();
    void item.run();
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = items[activeIndex];
      if (item) activate(item);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }

  if (!open) return null;

  return (
    <div role="dialog" aria-label="Command palette" aria-modal="true" className="fixed inset-0 z-50">
      <div className="absolute inset-0" onClick={close} />
      <div className="relative mx-auto mt-24 max-w-lg rounded border bg-white p-2 shadow">
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-listbox"
          aria-activedescendant={items[activeIndex] ? getCommandOptionId(items[activeIndex].id) : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder="Type a command..."
          className="w-full border p-2"
        />
        <ul id="command-palette-listbox" role="listbox" aria-label="Command results">
          {items.map((item, index) => (
            <li
              key={item.id}
              id={getCommandOptionId(item.id)}
              role="option"
              aria-selected={index === activeIndex}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(e) => {
                e.preventDefault();
                activate(item);
              }}
              className={`cursor-pointer px-2 py-1 ${index === activeIndex ? "bg-gray-100" : ""}`}
            >
              <span>{item.title}</span>
              {item.hint ? <span className="ml-2 text-xs text-gray-500">{item.hint}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
