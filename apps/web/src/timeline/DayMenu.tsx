import { ArrowDownToLine, ArrowLeft, ArrowRight, ArrowUpToLine, Ellipsis, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../i18n/preferences";

type Props = {
  position: number;
  dayCount: number;
  // The Trip holds as many Days as it may.
  full: boolean;
  // A Day change is on its way to the server.
  busy: boolean;
  // The Trip cannot be edited now.
  disabled: boolean;
  // Shown as a sheet from the bottom, with its own Cancel.
  phone: boolean;
  onAddEvent: () => void;
  onMove: (by: -1 | 1) => void;
  // The position the new empty Day takes.
  onInsert: (position: number) => void;
  onDelete: () => void;
};

// What can be done with one Day (design 11, 14), behind the "⋯" in its header.
export function DayMenu({ position, dayCount, full, busy, disabled, phone, onAddEvent, onMove, onInsert, onDelete }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const enabled = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? [])];

  // A menu left open when the Trip stops being editable must not stay usable.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    enabled()[0]?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  // The focus goes back to the button first, so what the action opens can take it from there.
  const run = (action: () => void) => () => {
    close();
    action();
  };

  function onKeyDown(e: KeyboardEvent) {
    if (!open || e.key === "Tab") return;
    // The page's shortcuts and its Esc stay out while the menu is open.
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      return close();
    }
    const items = enabled();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    items[(to + items.length) % items.length]?.focus();
  }

  const item = (label: string, Icon: typeof Plus, action: () => void, off = false) => (
    <button type="button" role="menuitem" tabIndex={-1} disabled={busy || off} onClick={run(action)}>
      <Icon size={15} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <div
      className="day-menu"
      ref={root}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        // Tabbing away closes the menu.
        if (open && e.relatedTarget && !root.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="ib"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("day.menu", { n: position })}
        title={t("day.menu", { n: position })}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={16} aria-hidden="true" />
      </button>
      {open && (
        <>
          {phone && <div className="day-menu-scrim" onClick={close} />}
          <div className="day-menu-list">
            <div ref={menu} role="menu" aria-label={t("day.menu", { n: position })}>
              {item(t("day.addEvent"), Plus, onAddEvent)}
              <hr />
              {item(t("day.earlier"), ArrowLeft, () => onMove(-1), position === 1)}
              {item(t("day.later"), ArrowRight, () => onMove(1), position === dayCount)}
              <hr />
              {item(t("day.insertBefore"), ArrowUpToLine, () => onInsert(position), full)}
              {item(t("day.insertAfter"), ArrowDownToLine, () => onInsert(position + 1), full)}
              <hr />
              <div className="danger">{item(t("day.delete"), Trash2, onDelete, dayCount === 1)}</div>
            </div>
            {phone && (
              <button type="button" className="btn day-menu-cancel" onClick={close}>
                {t("generic.cancel")}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
