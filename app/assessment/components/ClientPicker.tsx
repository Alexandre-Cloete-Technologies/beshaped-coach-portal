"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMessages } from "@/lib/i18n/LocaleProvider";

export interface PickerClient {
  id: string;
  name: string;
  email: string;
}

// Same avatar colours as the client list and dashboard.
const GRADIENTS = [
  "bg-gradient-to-br from-rose-400 to-pink-600",
  "bg-gradient-to-br from-purple-400 to-purple-600",
  "bg-gradient-to-br from-emerald-400 to-teal-600",
  "bg-gradient-to-br from-amber-400 to-orange-600",
  "bg-gradient-to-br from-blue-400 to-indigo-600",
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function ClientAvatar({ client, size = "md" }: { client: PickerClient; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
        GRADIENTS[client.id.charCodeAt(0) % GRADIENTS.length],
        size === "sm" ? "size-6 text-[10px]" : "size-8 text-xs"
      )}
    >
      {initials(client.name)}
    </span>
  );
}

/**
 * Pick one client: a button showing who's selected that opens a searchable list. The search only filters the
 * list, so it can never hide or clear the current choice.
 */
export default function ClientPicker({
  clients,
  loading,
  selectedId,
  draftIds,
  onSelect,
}: {
  clients: PickerClient[];
  loading: boolean;
  selectedId: string;
  /** Clients with an unsaved draft, marked "Draft" in the list. */
  draftIds?: ReadonlySet<string>;
  onSelect: (id: string) => void;
}) {
  const copy = useMessages().assessment;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labelId = useId();

  const selected = clients.find((c) => c.id === selectedId) ?? null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q));
  }, [clients, query]);

  // Close when clicking anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const openList = () => {
    setQuery("");
    setActive(Math.max(0, clients.findIndex((c) => c.id === selectedId)));
    setOpen(true);
  };

  const choose = (id: string) => {
    onSelect(id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = filtered[active];
      if (pick) choose(pick.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <p id={labelId} className="mb-1.5 block text-xs font-medium text-muted-foreground">
        {copy.client}
      </p>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={labelId}
        onClick={() => (open ? setOpen(false) : openList())}
        className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-border bg-card pl-2 pr-3 text-left text-sm text-card-foreground transition-colors hover:border-foreground/20 focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {selected ? (
          <>
            <ClientAvatar client={selected} size="sm" />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{selected.name}</span>
              <span className="ml-2 text-muted-foreground">{selected.email}</span>
            </span>
            {draftIds?.has(selected.id) && (
              <span
                className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                title={copy.draftBadgeHint}
              >
                {copy.draftBadge}
              </span>
            )}
          </>
        ) : (
          <span className="flex-1 pl-1 text-muted-foreground">{loading ? copy.loadingClients : copy.chooseClient}</span>
        )}
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-popover shadow-lg animate-in fade-in zoom-in-95 duration-100">
          <div className="relative border-b border-border">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
              aria-label={copy.searchClients}
              placeholder={copy.searchClientsPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onSearchKey}
              className="h-10 w-full bg-transparent pl-9 pr-3 text-sm text-popover-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
          <ul id={listId} role="listbox" aria-labelledby={labelId} className="max-h-72 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                {loading ? copy.loadingClients : copy.noClientsMatch}
              </li>
            ) : (
              filtered.map((client, i) => {
                const isSelected = client.id === selectedId;
                return (
                  <li
                    key={client.id}
                    id={`${listId}-${client.id}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(client.id)}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm",
                      i === active && "bg-muted"
                    )}
                  >
                    <ClientAvatar client={client} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-popover-foreground">{client.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{client.email}</span>
                    </span>
                    {draftIds?.has(client.id) && (
                      <span
                        className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
                        title={copy.draftBadgeHint}
                      >
                        {copy.draftBadge}
                      </span>
                    )}
                    {isSelected && <Check className="size-4 shrink-0 text-primary" />}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
