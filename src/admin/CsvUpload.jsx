import { useRef, useState } from "react";
import { adminRequest } from "./api";
import { Button, Notice } from "./ui";

const ERRORS_SHOWN = 8;

/* Choose a CSV, check what it would change, then confirm. Nothing is saved
   until the confirm button is pressed.

   resource      → "leaderboard" or "routine", the API path to use
   renderPreview → describes the checked file
   onImported    → receives the refreshed admin data */
export default function CsvUpload({
  resource,
  buttonLabel,
  confirmLabel,
  renderPreview,
  onImported,
}) {
  const inputRef = useRef(null);
  const [pending, setPending] = useState(null); // { filename, csv, preview }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (task) => {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const checkFile = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    setPending(null);
    run(async () => {
      const csv = await file.text();
      const preview = await adminRequest(`/${resource}/preview`, { method: "POST", csv });
      setPending({ filename: file.name, csv, preview });
    });
    event.target.value = ""; // lets the same file be chosen again after a fix
  };

  const confirm = () =>
    run(async () => {
      const data = await adminRequest(
        `/${resource}/import?filename=${encodeURIComponent(pending.filename)}`,
        { method: "POST", csv: pending.csv },
      );
      setPending(null);
      onImported(data);
    });

  const errors = pending?.preview.errors || [];

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={checkFile}
        className="hidden"
        aria-label={buttonLabel}
      />
      {!pending && (
        <Button variant="primary" disabled={busy} onClick={() => inputRef.current.click()}>
          {busy ? "Checking file…" : buttonLabel}
        </Button>
      )}
      {error && <Notice>{error}</Notice>}
      {pending && (
        <div className="space-y-4 rounded-xl border border-line-strong bg-raised p-4">
          <p className="text-sm font-medium break-all text-ink">{pending.filename}</p>
          {errors.length > 0 ? (
            <Notice>
              <p className="font-medium">
                This file can’t be used. The screen has not changed.
              </p>
              <ul className="mt-1 list-disc pl-5">
                {errors.slice(0, ERRORS_SHOWN).map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
              {errors.length > ERRORS_SHOWN && (
                <p className="mt-1">and {errors.length - ERRORS_SHOWN} more.</p>
              )}
            </Notice>
          ) : (
            renderPreview(pending.preview)
          )}
          <div className="flex flex-wrap gap-2">
            {errors.length === 0 && (
              <Button variant="primary" disabled={busy} onClick={confirm}>
                {busy ? "Saving…" : confirmLabel}
              </Button>
            )}
            <Button disabled={busy} onClick={() => setPending(null)}>
              {errors.length ? "Close" : "Cancel"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
