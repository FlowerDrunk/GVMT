import { useRef, type ReactNode } from "react";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import type { Translator } from "../../lib/i18n";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy?: string;
  className?: string;
  children: ReactNode;
  preventBackdropClose?: boolean;
}

export function Modal({ open, onClose, labelledBy, className, children, preventBackdropClose }: ModalProps) {
  // Controlled dialogs can be opened from a shortcut without a Radix DialogTrigger.
  const origin = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen && !preventBackdropClose) onClose();
    }}>
      <DialogContent
        className={className}
        aria-labelledby={labelledBy}
        onOpenAutoFocus={() => {
          origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          const previous = origin.current;
          if (!previous?.isConnected || !previous.getClientRects().length || previous.matches(":disabled")) return;
          if (document.querySelector('[role="dialog"][data-state="open"]') && !previous.closest('[role="dialog"][data-state="open"]')) return;
          event.preventDefault();
          previous.focus({ preventScroll: true });
        }}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ModalHeading({
  eyebrow,
  title,
  titleId,
  onClose,
  t,
}: {
  eyebrow: string;
  title: string;
  titleId: string;
  onClose: () => void;
  t: Translator;
}) {
  return (
    <div className="modal-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <DialogTitle asChild>
          <h3><span id={titleId}>{title}</span></h3>
        </DialogTitle>
      </div>
      <Button variant="icon" onClick={onClose} title={t("ui.close")}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </Button>
    </div>
  );
}
