import MessageView from "../component/MessageView";
import useScreenMessage from "../hooks/useScreenMessage";

/* The screen inside the studio: only the message, along the bottom. The strip is
   as high as on Layer1 at this size. Sizes are in px of the 1080 px high screen
   and grow or shrink with it. */
const size = (px) => `${(px / 1080) * 100}vh`;

export default function StudioScreen() {
  const { shown, look, leaving, now } = useScreenMessage("studio");

  return (
    <div className="flex h-screen w-screen items-end overflow-hidden" style={{ padding: size(17) }}>
      <div className="w-full" style={{ height: size(shown?.qr ? 251 : 140) }} aria-live="polite">
        {shown && <MessageView key={look} message={shown} now={now} leaving={leaving} />}
      </div>
    </div>
  );
}
