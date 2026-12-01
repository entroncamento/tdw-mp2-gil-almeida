import { useEffect, useId, useRef, type ReactNode } from "react";

// Native dialog supplies modal focus containment and Escape handling.
export function ActionDialog({ title, children, onClose, busy = false, className = "" }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className={`command-dialog action-dialog ${className}`} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div className="command-content">
      <div className="command-heading"><h2 id={heading}>{title}</h2><button className="auth-secondary" type="button" disabled={busy} onClick={onClose} aria-label="Close dialog">×</button></div>
      {children}
    </div>
  </dialog>;
}
