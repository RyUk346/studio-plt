import { useEffect, useState } from "react";
import useNow from "./useNow";
import { API_BASE } from "../utils/api";

/* The message on one of the screens, shown for the time staff picked in the
   admin panel. */
const POLL_MS = 5000;
const COUNTDOWN_CHECK_MS = 10_000;

// How long a message takes to leave. Keep in step with messageStrip.css.
const exitMs = ({ lines }) => 600 + 120 * lines.length + 100;

// Changing only the times shouldn't make a message leave and come back.
const lookOf = (message) => {
  if (!message) return "";
  const { from: _from, to: _to, ...look } = message;
  return JSON.stringify(look);
};

// The message on now, and how far this screen's clock is behind the server's.
function useCurrentMessage(screen) {
  const [state, setState] = useState({ message: null, skew: 0 });

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/message?screen=${screen}`);
        if (!res.ok) return;
        const { now, message } = await res.json();
        if (cancelled) return;
        setState((old) =>
          JSON.stringify(old.message) === JSON.stringify(message)
            ? old
            : { message, skew: now - Date.now() },
        );
      } catch {
        // Offline: keep what's showing. It still ends on time.
      }
    };

    load();
    const interval = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [screen]);

  return state;
}

/* `shown` is null while there's nothing to draw. Give MessageView `look` as its
   key, so every new message comes in with its animation. */
export default function useScreenMessage(screen) {
  const { message, skew } = useCurrentMessage(screen);
  const now = useNow(COUNTDOWN_CHECK_MS) + skew;
  const [shown, setShown] = useState(null); // on the screen, possibly leaving
  const [leaving, setLeaving] = useState(false);

  // A new message comes in. A changed or ended one leaves first.
  useEffect(() => {
    if (shown === message) return;

    const swap = () => {
      setShown(message);
      setLeaving(false);
    };
    if (!shown || lookOf(shown) === lookOf(message)) {
      const timer = setTimeout(swap, 0);
      return () => clearTimeout(timer);
    }

    const leave = setTimeout(() => setLeaving(true), 0);
    const next = setTimeout(swap, exitMs(shown));
    return () => {
      clearTimeout(leave);
      clearTimeout(next);
    };
  }, [message, shown]);

  // Leave just before the chosen end time, even if the connection has dropped.
  useEffect(() => {
    if (!shown) return;
    const delay = shown.to - (Date.now() + skew) - exitMs(shown);
    // setTimeout can't wait longer than about 24 days; the poll covers that.
    if (delay > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setLeaving(true), Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [shown, skew]);

  return { shown, look: lookOf(shown), leaving, now };
}
