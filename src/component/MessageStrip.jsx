import { useEffect, useState } from "react";
import useNow from "../hooks/useNow";
import { API_BASE } from "../utils/api";
import MessageView from "./MessageView";

/* The bottom strip: messages written in the admin panel, shown for the time
   staff picked. Nothing is drawn while no message is on. */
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
function useCurrentMessage() {
  const [state, setState] = useState({ message: null, skew: 0 });

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/message`);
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
  }, []);

  return state;
}

export default function MessageStrip() {
  const { message, skew } = useCurrentMessage();
  const now = useNow(COUNTDOWN_CHECK_MS) + skew;
  const [shown, setShown] = useState(null); // on the strip, possibly leaving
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

  // A QR code needs a taller strip to be scannable from across the room.
  const height = shown?.qr ? "h-48 max-[1750px]:h-30" : "h-35 max-[1750px]:h-15";

  return (
    <div className={`w-full shrink-0 ${height}`} aria-live="polite">
      {shown && <MessageView key={lookOf(shown)} message={shown} now={now} leaving={leaving} />}
    </div>
  );
}
