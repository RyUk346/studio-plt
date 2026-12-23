import { useLayoutEffect, useRef, useState } from "react";
import { SCREENS, isFor } from "../../server/messageOptions";
import MessageView from "../component/MessageView";

// The strip along the bottom of each screen, in px. A QR code makes it taller.
const STRIPS = {
  reception: { width: 1419, height: 80, heightWithQr: 120 }, // of 1720 × 516
  studio: { width: 1886, height: 167, heightWithQr: 251 }, // of 1920 × 1080
};

/* The message as one screen draws it, scaled down to fit the page. */
export default function MessagePreview({ message, screen, now }) {
  const boxRef = useRef(null);
  const [scale, setScale] = useState(0);
  const { width, height: plain, heightWithQr } = STRIPS[screen];
  const height = message.link ? heightWithQr : plain;

  useLayoutEffect(() => {
    const update = () => setScale(boxRef.current.clientWidth / width);
    const observer = new ResizeObserver(update);
    observer.observe(boxRef.current);
    update();
    return () => observer.disconnect();
  }, [width]);

  return (
    <div
      ref={boxRef}
      className="overflow-hidden rounded-lg bg-stone-700"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <div className="origin-top-left" style={{ width, height, transform: `scale(${scale})` }}>
        <MessageView message={{ ...message, qr: message.link }} now={now} />
      </div>
    </div>
  );
}

/* What's on each screen. `render` gets a screen's key. */
export function ScreenList({ screens = Object.keys(SCREENS), render }) {
  return (
    <div className="space-y-4">
      {screens.map((screen) => (
        <div key={screen}>
          <p className="mb-1.5 text-[13px] text-muted">{SCREENS[screen]}</p>
          {render(screen)}
        </div>
      ))}
    </div>
  );
}

/* A message on every screen it's for. */
export function MessagePreviews({ message, now }) {
  return (
    <ScreenList
      screens={Object.keys(SCREENS).filter((screen) => isFor(message, screen))}
      render={(screen) => <MessagePreview message={message} screen={screen} now={now} />}
    />
  );
}
