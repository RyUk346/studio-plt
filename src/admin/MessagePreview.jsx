import { useLayoutEffect, useRef, useState } from "react";
import MessageView from "../component/MessageView";

// The strip on a 1920 × 1080 screen, in px.
const STRIP_WIDTH = 1570;
const STRIP_HEIGHT = 140;
const STRIP_HEIGHT_WITH_QR = 192;

/* The message as the screen draws it, scaled down to fit the page. */
export default function MessagePreview({ message, now }) {
  const boxRef = useRef(null);
  const [scale, setScale] = useState(0);
  const height = message.link ? STRIP_HEIGHT_WITH_QR : STRIP_HEIGHT;

  useLayoutEffect(() => {
    const update = () => setScale(boxRef.current.clientWidth / STRIP_WIDTH);
    const observer = new ResizeObserver(update);
    observer.observe(boxRef.current);
    update();
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={boxRef}
      className="overflow-hidden rounded-lg bg-stone-700"
      style={{ aspectRatio: `${STRIP_WIDTH} / ${height}` }}
    >
      <div
        className="origin-top-left"
        style={{ width: STRIP_WIDTH, height, transform: `scale(${scale})` }}
      >
        <MessageView message={{ ...message, qr: message.link }} now={now} />
      </div>
    </div>
  );
}
