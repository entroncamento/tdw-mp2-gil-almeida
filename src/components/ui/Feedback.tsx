import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../../features/auth/AuthProvider";

type Notice = { text: string; error: boolean; identity: number | undefined };
const FeedbackContext = createContext<(text: string, error?: boolean) => void>(() => {});
export const useFeedback = () => useContext(FeedbackContext);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const identity = auth.user?.id;
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [stored, setNotice] = useState<Notice | null>(null);
  const notice = stored?.identity === identity ? stored : null;
  const timeout = useRef<number | undefined>(undefined);
  const notify = useCallback((text: string, error = false) => {
    if (identity !== currentIdentity.current) return;
    window.clearTimeout(timeout.current);
    setNotice({ text, error, identity });
    if (!error) timeout.current = window.setTimeout(() => setNotice(null), 6500);
  }, [identity]);
  useEffect(() => { setNotice(null); return () => window.clearTimeout(timeout.current); }, [identity]);
  return <FeedbackContext.Provider value={notify}>
    {children}
    <div className="feedback-announcement" role="status" aria-live="polite">{notice && !notice.error ? notice.text : ""}</div>
    <div className="feedback-announcement" role="alert">{notice?.error ? notice.text : ""}</div>
    {notice && <aside className={`feedback-toast${notice.error ? " feedback-error" : ""}`}><span aria-hidden="true">{notice.error ? "!" : "✓"}</span><p>{notice.text}</p><button type="button" aria-label="Dismiss notification" onClick={() => setNotice(null)}>×</button></aside>}
  </FeedbackContext.Provider>;
}
