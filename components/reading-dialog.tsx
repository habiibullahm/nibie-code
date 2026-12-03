"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ScanText, X } from "lucide-react";

type Reading = { text: string; truncated: boolean };

// Shows what the vision reader transcribed. Mounted only while open, so the text loads on open and is never kept between files.
function ReadingDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        const payload = await response.json().catch(() => null) as (Partial<Reading> & { error?: string }) | null;
        if (controller.signal.aborted) return;
        if (!response.ok || typeof payload?.text !== "string") setError(payload?.error ?? "We couldn't load that. Please try again.");
        else setReading({ text: payload.text, truncated: Boolean(payload.truncated) });
      } catch {
        if (!controller.signal.aborted) setError("We couldn't load that. Please try again.");
      }
    })();
    return () => controller.abort();
  }, [url]);

  return <dialog ref={dialogRef} className="reading-dialog" aria-labelledby={titleId} onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="reading-dialog-head">
      <h2 id={titleId}>What Nibie read</h2>
      <button type="button" className="attachment-chip-action" aria-label="Close" title="Close" onClick={onClose}><X size={14} aria-hidden="true" /></button>
    </div>
    {error ? <p className="privacy-error" role="alert">{error}</p>
      : !reading ? <p role="status">Loading…</p>
      : <>
        {reading.truncated ? <p className="reading-dialog-note">Partly read</p> : null}
        <pre className="reading-dialog-text">{reading.text}</pre>
      </>}
  </dialog>;
}

// Icon button that opens the dialog for one file. Render it only for vision-read files.
export function ReadingButton({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    // The page is inert until the modal unmounts and closes, so focus after the commit.
    requestAnimationFrame(() => buttonRef.current?.focus());
  }
  return <>
    <button ref={buttonRef} type="button" className="attachment-chip-action" aria-label="What Nibie read" title="What Nibie read" onClick={() => setOpen(true)}><ScanText size={13} aria-hidden="true" /></button>
    {open ? <ReadingDialog url={url} onClose={close} /> : null}
  </>;
}
