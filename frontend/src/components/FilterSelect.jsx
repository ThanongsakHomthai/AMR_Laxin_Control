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
  multiple = false,
  searchable = true,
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
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState(null);
  const openUpRef = useRef(false);

  const items = useMemo(() => {
    const list = options
      .filter((item) => item && item.value != null && String(item.value) !== "")
      .map((item) => ({ value: String(item.value), label: String(item.label ?? item.value) }));
    if (allowEmpty) list.unshift({ value: "", label: emptyLabel || placeholder || "—" });
    return list;
  }, [options, allowEmpty, emptyLabel, placeholder]);

  const selectedValues = multiple
    ? (Array.isArray(value) ? value.map((item) => String(item)).filter(Boolean) : [])
    : [];
  const selectedSet = new Set(selectedValues);
  const current = multiple ? "" : String(value ?? "");
  const currentLabel = multiple
    ? items.filter((item) => selectedSet.has(item.value)).map((item) => item.label).join(", ")
    : items.find((item) => item.value === current)?.label || (current ? current : "");
  const hasValue = multiple ? selectedValues.length > 0 : Boolean(current);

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
    const spaceAbove = rect.top;
    let openUp = openUpRef.current;
    if (!open) openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    else if (openUp && spaceBelow > 260) openUp = false;
    else if (!openUp && spaceBelow < 160 && spaceAbove > spaceBelow) openUp = true;
    openUpRef.current = openUp;
    setBox({
      left: rect.left,
      width: rect.width,
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
    });
  }

  function openMenu() {
    if (disabled) return;
    if (open) {
      closeMenu();
      return;
    }
    setQuery("");
    setActive(-1);
    setOpen(true);
    place();
  }

  function closeMenu() {
    setOpen(false);
    setQuery("");
  }

  function commit(next) {
    if (multiple) {
      const nextValues = selectedSet.has(next)
        ? selectedValues.filter((item) => item !== next)
        : [...selectedValues, next];
      onChange?.(nextValues);
      return;
    }
    onChange?.(next);
    closeMenu();
  }

  function clearValue() {
    onChange?.(multiple ? [] : "");
  }

  useEffect(() => {
    if (!open) return undefined;
    if (searchable) inputRef.current?.focus();
    function onDoc(event) {
      if (rootRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      closeMenu();
    }
    function onMove(event) {
      const target = event?.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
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
  }, [open, searchable]);

  useEffect(() => {
    setActive(String(query || "").trim() ? 0 : -1);
  }, [query]);

  useEffect(() => {
    if (!open || active < 0) return;
    const menu = menuRef.current;
    const node = menu?.querySelector(".filter-select-option.is-active");
    if (!menu || !node) return;
    const top = node.offsetTop;
    const bottom = top + node.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, [active, open]);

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
      setActive((index) => (shown.length ? (index <= 0 ? shown.length - 1 : index - 1) : -1));
      return;
    }
    if (event.key === "Enter" || (!searchable && event.key === " ")) {
      event.preventDefault();
      const row = shown[active];
      if (row) commit(row.value);
    }
  }

  function onButtonKeyDown(event) {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (!searchable) onKeyDown(event);
  }

  return (
    <div
      ref={rootRef}
      className={"filter-select" + (disabled ? " is-disabled" : "") + (className ? ` ${className}` : "")}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {open && searchable ? (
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
      ) : clearable && hasValue ? (
        <div className="filter-select-face">
          <button
            type="button"
            className="filter-select-btn has-clear"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open}
            onClick={openMenu}
            onKeyDown={onButtonKeyDown}
          >
            <span title={currentLabel}>{currentLabel || placeholder || emptyLabel}</span>
          </button>
          <button
            className="filter-select-clear"
            type="button"
            aria-label={t("common.clear")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              clearValue();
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
          aria-expanded={open}
          onClick={openMenu}
          onKeyDown={onButtonKeyDown}
        >
          <span title={currentLabel}>{currentLabel || placeholder || emptyLabel}</span>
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
              aria-multiselectable={multiple || undefined}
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
                    aria-selected={multiple ? selectedSet.has(item.value) : item.value === current}
                    className={
                      "filter-select-option" +
                      (multiple ? " is-check" : "") +
                      (index === active ? " is-active" : "") +
                      ((multiple ? selectedSet.has(item.value) : item.value === current) ? " is-current" : "")
                    }
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => commit(item.value)}
                  >
                    {multiple ? (
                      <span className="filter-select-mark" aria-hidden="true">
                        {selectedSet.has(item.value) ? (
                          <svg viewBox="0 0 16 16">
                            <path d="M3.5 8.5l3 3 6-6.5" />
                          </svg>
                        ) : null}
                      </span>
                    ) : null}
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
