import { useCallback, useEffect, useRef, useState } from "react";
import { PiCheckCircle } from "react-icons/pi";
import { ConfirmContext, ToastContext } from "./feedback";
import { Button } from "./ui";

const TOAST_MS = 3500;

function ConfirmDialog({ title, body, action, onAnswer }) {
  const ref = useRef(null);
  useEffect(() => ref.current.showModal(), []);

  return (
    <dialog
      ref={ref}
      onClose={() => onAnswer(false)}
      aria-labelledby="confirm-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-5 text-ink"
    >
      <h2 id="confirm-title" className="text-base font-semibold break-words">
        {title}
      </h2>
      {body && <p className="mt-2 text-sm leading-relaxed break-words text-muted">{body}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={() => onAnswer(false)}>Cancel</Button>
        <Button variant="primary" onClick={() => onAnswer(true)}>
          {action}
        </Button>
      </div>
    </dialog>
  );
}

/* Short "Saved" notes and "Are you sure?" questions for every admin page. */
export default function FeedbackProvider({ children }) {
  const [toast, setToast] = useState(null);
  const [question, setQuestion] = useState(null);

  const showToast = useCallback((text) => setToast({ text }), []);
  const confirm = useCallback(
    (options) => new Promise((resolve) => setQuestion({ ...options, resolve })),
    [],
  );
  const answer = (yes) => {
    question.resolve(yes);
    setQuestion(null);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={showToast}>
      <ConfirmContext.Provider value={confirm}>
        {children}
        {question && <ConfirmDialog {...question} onAnswer={answer} />}
        <div
          role="status"
          className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center sm:justify-end"
        >
          {toast && (
            <p className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink shadow-lg">
              <PiCheckCircle className="shrink-0 text-lg text-success" aria-hidden="true" />
              {toast.text}
            </p>
          )}
        </div>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}
