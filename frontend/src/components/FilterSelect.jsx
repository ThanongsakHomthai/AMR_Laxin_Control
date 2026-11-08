import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePrefs } from "@/hooks/usePrefs.js";

function rankMatch(label, query) {
  const text = String(label || "").toLowerCase();
  const q = String(query || "").trim().toLowerCase();
  if (!q) return 0;
  if (text.startsWith(q)) return 1;
  const words = text.split(/[\s·,./_:-]+/);
  if (words.some((word) => word.startsWith(q))) return 2;
  if (text.includes(q)) return 3;
  return -1;
}

export function FilterSelect({
  value,
  options = [],
  onChange,
  placeholder = "",
  emptyLabel = "",
  allowEmpty = false,
  clearable = false,
  disabled = false,
  className = "",
  menuClassName = "",
}) {
  const { t } = usePrefs();
  const listId = useId();
  const rootRef = useRef(null);
  const menuRef = useRef(null);
  const inputRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [box, setBox] = useState(null);

  const items = useMemo(() => {
    const list = options
      .filter((item) => item && item.value != null && String(item.value) !== "")
      .map((item) => ({ value: String(item.value), label: String(item.label ?? item.value) }));
    if (allowEmpty) list.unshift({ value: "", label: emptyLabel || placeholder || "—" });
    return list;
  }, [options, allowEmpty, emptyLabel, placeholder]);

  const current = String(value ?? "");
  const currentLabel = items.find((item) => item.value === current)?.label || (current ? current : "");

  const shown = useMemo(() => {
    return items
      .map((item) => ({ item, rank: rankMatch(`${item.label} ${item.value}`, query) }))
      .filter((row) => row.rank >= 0)
      .sort((a, b) => {
        if (!String(query || "").trim()) return 0;
        return a.rank - b.rank || a.item.label.localeCompare(b.item.label, undefined, { numeric: true, sensitivity: "base" });
      })
      .map((row) => row.item);
  }, [items, query]);

  function place() {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 220 && rect.top > spaceBelow;
    setBox({
      left: Math.max(8, rect.left),
      width: Math.max(160, rect.width),
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
    });
  }

  function openMenu() {
    if (disabled) return;
    setQuery("");
    setActive(0);
    setOpen(true);
    place();
  }

  function closeMenu() {
    setOpen(false);
    setQuery("");
  }

  function pick(next) {
    onChange?.(next);
    closeMenu();
  }

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    function onDoc(event) {
      if (rootRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      closeMenu();
    }
    function onMove() {
      place();
    }
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const node = menuRef.current?.querySelector(".filter-select-option.is-active");
    node?.scrollIntoView?.({ block: "nearest" });
  }, [active, open, shown.length]);

  function onKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(shown.length - 1, index + 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const row = shown[active] || shown[0];
      if (row) pick(row.value);
    }
  }

  return (
    <div
      ref={rootRef}
      className={"filter-select" + (disabled ? " is-disabled" : "") + (className ? ` ${className}` : "")}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {open ? (
        <input
          ref={inputRef}
          className="filter-select-input"
          value={query}
          placeholder={t("select.filter")}
          aria-controls={listId}
          aria-expanded="true"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      ) : clearable && current ? (
        <div className="filter-select-face">
          <button
            type="button"
            className="filter-select-btn has-clear"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded="false"
            onClick={openMenu}
          >
            <span>{currentLabel || placeholder || emptyLabel}</span>
          </button>
          <button
            className="filter-select-clear"
            type="button"
            aria-label={t("common.clear")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              onChange?.("");
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={"filter-select-btn" + (currentLabel ? "" : " is-placeholder")}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded="false"
          onClick={openMenu}
        >
          <span>{currentLabel || placeholder || emptyLabel}</span>
          <span className="filter-select-caret" aria-hidden="true" />
        </button>
      )}
      {open && box
        ? createPortal(
            <div
              ref={menuRef}
              id={listId}
              className={"filter-select-menu" + (menuClassName ? ` ${menuClassName}` : "")}
              role="listbox"
              style={{
                left: box.left,
                width: box.width,
                top: box.top,
                bottom: box.bottom,
              }}
            >
              {shown.length ? (
                shown.map((item, index) => (
                  <button
                    key={`${item.value}-${index}`}
                    type="button"
                    role="option"
                    aria-selected={item.value === current}
                    className={
                      "filter-select-option" +
                      (index === active ? " is-active" : "") +
                      (item.value === current ? " is-current" : "")
                    }
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pick(item.value)}
                  >
                    {item.label}
                  </button>
                ))
              ) : (
                <p className="filter-select-empty">{t("select.noMatch")}</p>
              )}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
