import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";

interface ThemedSelectOption {
  value: string;
  label: string;
}

interface ThemedSelectProps {
  value: string;
  options: ThemedSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
}

export function ThemedSelect({
  value,
  options,
  onChange,
  ariaLabel,
  className = "",
  disabled = false,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const [menuContainer, setMenuContainer] = useState<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selected = options[selectedIndex] ?? options[0];

  function openMenu() {
    if (disabled) return;
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 30 + 8, 240);
    const dialog = trigger.closest<HTMLElement>('[role="dialog"]');
    const width = Math.max(rect.width, 150);

    if (dialog) {
      const dialogRect = dialog.getBoundingClientRect();
      const relativeLeft = rect.left - dialogRect.left - dialog.clientLeft;
      const relativeTop = rect.bottom - dialogRect.top - dialog.clientTop + 4;
      const spaceBelow = dialog.clientHeight - (rect.bottom - dialogRect.top - dialog.clientTop);
      const spaceAbove = rect.top - dialogRect.top - dialog.clientTop;
      const openAbove = spaceBelow < estimatedHeight + 12 && spaceAbove > estimatedHeight;
      setMenuContainer(dialog);
      setMenuStyle({
        position: "absolute",
        left: relativeLeft,
        width,
        maxHeight: 240,
        zIndex: 10000,
        ...(openAbove
          ? { bottom: dialog.clientHeight - spaceAbove + 4 }
          : { top: relativeTop }),
      });
    } else {
      const openAbove = window.innerHeight - rect.bottom < estimatedHeight + 12 && rect.top > estimatedHeight;
      setMenuContainer(document.body);
      setMenuStyle({
        position: "fixed",
        left: rect.left,
        width,
        maxHeight: 240,
        zIndex: 10000,
        ...(openAbove
          ? { bottom: window.innerHeight - rect.top + 4 }
          : { top: rect.bottom + 4 }),
      });
    }
    setActiveIndex(selectedIndex);
    setOpen(true);
  }

  function select(option: ThemedSelectOption) {
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, options.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => Math.max(index - 1, 0));
      } else if (event.key === "Home") {
        event.preventDefault();
        setActiveIndex(0);
      } else if (event.key === "End") {
        event.preventDefault();
        setActiveIndex(options.length - 1);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const option = options[activeIndex];
        if (option) select(option);
      }
    };
    const closeOnResize = () => setOpen(false);
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", closeOnResize);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", closeOnResize);
    };
  }, [open, activeIndex, options, onChange]);

  useEffect(() => {
    if (!open) return;
    const active = menuRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    active?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  return (
    <div className={`themed-select ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className="themed-select-trigger"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) openMenu();
          }
        }}
      >
        <span className="themed-select-value">{selected?.label ?? value}</span>
        <svg className="themed-select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open
        ? createPortal(
            <div ref={menuRef} className="themed-select-menu" style={menuStyle} role="listbox" aria-label={ariaLabel}>
              {options.map((option, index) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  data-index={index}
                  className={`themed-select-option ${index === activeIndex ? "active" : ""} ${option.value === value ? "selected" : ""}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(option)}
                >
                  <span>{option.label}</span>
                  {option.value === value ? <span aria-hidden="true">✓</span> : null}
                </button>
              ))}
            </div>,
            menuContainer ?? document.body,
          )
        : null}
    </div>
  );
}
