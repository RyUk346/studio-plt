import { useLayoutEffect, useRef, useState } from "react";
import { QRCode } from "react-qr-code";
import { daysUntil, minutesUntil } from "../utils/ukTime";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/dancing-script";
import "@fontsource/bebas-neue";
import "./messageStrip.css";

/* Draws one message to fill its parent. Used on the screen and for the preview
   in the admin panel, so both always look the same.

   Every size is relative to one font size. That's a share of the strip's
   height, or less when the message wouldn't fit. */
const MIN_FONT_PX = 6;
const FONT_SHARE = 0.4;
const QR_GAP = 0.1; // of the strip's height

function fitFontSize(el, width, height) {
  let low = MIN_FONT_PX;
  let high = Math.max(MIN_FONT_PX, Math.floor(height * FONT_SHARE)) + 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    el.style.fontSize = `${middle}px`;
    if (el.scrollWidth <= width && el.scrollHeight <= height) low = middle;
    else high = middle;
  }
  return low;
}

function Piece({ piece, firstLetter }) {
  const { text, color } = piece;
  const className = [
    piece.bold && "message-bold",
    piece.italic && "italic",
    piece.underline && "underline",
    piece.size && `message-${piece.size}`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={className} style={{ color }}>
      {firstLetter === undefined
        ? text
        : [...text].map((letter, i) => (
            <span key={i} className="message-letter" style={{ "--letter": firstLetter + i }}>
              {letter}
            </span>
          ))}
    </span>
  );
}

// What's left as [number, unit] pairs: days, or hours and minutes on the last day.
function timeLeft(date, now) {
  const days = daysUntil(date, now);
  if (days !== 1) return [[days, "days"]];
  const minutes = minutesUntil(date, now);
  if (minutes < 60) return [[minutes, "m"]];
  return [
    [Math.floor(minutes / 60), "h"],
    [String(minutes % 60).padStart(2, "0"), "m"],
  ];
}

function Countdown({ name, date, now }) {
  const left = timeLeft(date, now);
  if (left[0][0] === 0) return <span className="message-bold">{name} is here!</span>;
  const inDays = left[0][1] === "days";
  return (
    <span className="message-countdown">
      <span className="message-number">
        {inDays
          ? left[0][0]
          : left.map(([number, unit]) => (
              <span key={unit} className="message-time">
                {number}
                <span className="message-time-unit">{unit}</span>
              </span>
            ))}
      </span>
      <span className="message-unit">
        <span>{inDays ? "days till" : "till"}</span>
        <span className="message-bold">{name}</span>
      </span>
    </span>
  );
}

// The size all of the text has, if it's the same everywhere.
function sharedSize(lines) {
  const sizes = new Set(
    lines
      .flat()
      .filter((piece) => piece.text.trim())
      .map((piece) => piece.size),
  );
  return sizes.size === 1 ? [...sizes][0] : undefined;
}

function Content({ message, now }) {
  const { lines, animation } = message;
  // Once the day is over, only the text stays.
  const countdown =
    message.countdown && daysUntil(message.countdown.date, now) >= 0 ? message.countdown : null;
  // The countdown goes along with the text, unless only some words are resized.
  const countdownSize = sharedSize(lines);
  const partCount = lines.length + (countdown ? 1 : 0);
  const order = (index) => ({
    "--from-start": index,
    "--from-end": partCount - 1 - index,
  });
  // Position of each piece's first letter, for the typewriter.
  const lengths = lines.flat().map((piece) => [...piece.text].length);
  const firstLetter = (line, piece) => {
    const index = lines.slice(0, line).flat().length + piece;
    return lengths.slice(0, index).reduce((sum, length) => sum + length, 0);
  };

  return (
    <>
      {lines.length > 0 && (
        <div className="message-lines">
          {lines.map((pieces, line) => (
            <div key={line} className="message-part" style={order(line)}>
              {pieces.map((piece, i) => (
                <Piece
                  key={i}
                  piece={piece}
                  firstLetter={animation === "typewriter" ? firstLetter(line, i) : undefined}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      {countdown && (
        <div
          className={`message-part message-aside ${countdownSize ? `message-${countdownSize}` : ""}`}
          style={order(lines.length)}
        >
          <Countdown {...countdown} now={now} />
        </div>
      )}
    </>
  );
}

export default function MessageView({ message, now, leaving = false }) {
  const stripRef = useRef(null);
  const measureRef = useRef(null);
  const [fontSize, setFontSize] = useState(0);
  const hasQr = Boolean(message.qr);
  // What changes how much room the message needs.
  const { lines, font, countdown } = message;
  const left = countdown && timeLeft(countdown.date, now).join();

  // Sized before anything is painted, and again when the strip resizes or a
  // font arrives.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = strip;
      const qrWidth = hasQr ? height * (1 + QR_GAP) : 0;
      setFontSize(fitFontSize(measureRef.current, width - qrWidth, height));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(strip);
    fit();
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, [lines, font, countdown, left, hasQr]);

  return (
    <div
      ref={stripRef}
      className="message-strip"
      data-font={font}
      data-align={message.align}
      data-background={message.background}
      data-animation={message.animation}
      data-leaving={leaving}
    >
      <div ref={measureRef} className="message-content message-measure" aria-hidden="true">
        <Content message={message} now={now} />
      </div>
      {fontSize > 0 && (
        <>
          <div className="message-content" style={{ fontSize }}>
            <Content message={message} now={now} />
          </div>
          {hasQr && (
            <div className="message-qr">
              <QRCode value={message.qr} size={256} className="h-full w-full" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
