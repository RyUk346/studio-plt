import useScreenMessage from "../hooks/useScreenMessage";
import MessageView from "./MessageView";

/* The strip along the bottom of the reception screen. Nothing is drawn while no
   message is on. */
export default function MessageStrip() {
  const { shown, look, leaving, now } = useScreenMessage("reception");

  // 15.5% of the screen's height, as on the studio screen. A QR code needs a
  // taller strip to be scannable from across the room.
  const height = shown?.qr ? "h-48 lp:h-30" : "h-[10.4375rem] lp:h-20";

  return (
    <div className={`w-full shrink-0 ${height}`} aria-live="polite">
      {shown && <MessageView key={look} message={shown} now={now} leaving={leaving} />}
    </div>
  );
}
