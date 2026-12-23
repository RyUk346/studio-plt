import useScreenMessage from "../hooks/useScreenMessage";
import MessageView from "./MessageView";

/* The strip along the bottom of the reception screen. Nothing is drawn while no
   message is on. */
export default function MessageStrip() {
  const { shown, look, leaving, now } = useScreenMessage("reception");

  // A QR code needs a taller strip to be scannable from across the room.
  const height = shown?.qr ? "h-48 max-[1750px]:h-30" : "h-35 max-[1750px]:h-15";

  return (
    <div className={`w-full shrink-0 ${height}`} aria-live="polite">
      {shown && <MessageView key={look} message={shown} now={now} leaving={leaving} />}
    </div>
  );
}
