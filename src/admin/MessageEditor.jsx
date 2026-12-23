import { useState } from "react";
import { PiPlay } from "react-icons/pi";
import {
  ALIGNMENTS,
  ANIMATIONS,
  BACKGROUNDS,
  FONTS,
  MAX_LINES,
  MAX_LINE_LENGTH,
  SHOW_ON,
} from "../../server/messageOptions";
import { fromUkInput, toUkInput } from "../utils/ukTime";
import { MessagePreviews } from "./MessagePreview";
import TextEditor from "./TextEditor";
import { TEMPLATES, blankDraft, endOfDay } from "./messageDraft";
import { inputClass } from "./styles";
import { Button, Field, Notice, Panel, Segmented, Switch } from "./ui";

const DAY_MS = 24 * 60 * 60 * 1000;
const LENGTHS = { "1 day": 1, "3 days": 3, "1 week": 7, "1 month": 30 };

function Choice({ label, ...props }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-sm font-medium text-ink">{label}</p>
      <Segmented label={label} {...props} />
    </div>
  );
}

/* Writes a new message or changes one. `initial` is a draft. */
export default function MessageEditor({ initial, isNew, now, busy, error, onSave, onCancel }) {
  const [draft, setDraft] = useState(initial);
  // Bumped to load a template's words into the text editor.
  const [version, setVersion] = useState(0);
  const [replays, setReplays] = useState(0);

  const change = (changes) => setDraft((old) => ({ ...old, ...changes }));
  const { countdown, link } = draft;
  const isEmpty = !draft.lines.length && !countdown && !link;

  const applyTemplate = (template) => {
    setDraft({ ...blankDraft(now), screen: draft.screen, ...template(now) });
    setVersion(version + 1);
  };

  const setCountdownDate = (date) => {
    change({ countdown: { ...countdown, date } });
    // Keep it up until the day itself is over.
    if (date && draft.to < endOfDay(date)) change({ to: endOfDay(date) });
  };

  const setLength = (days) => {
    const from = fromUkInput(draft.from);
    if (!Number.isNaN(from)) change({ to: toUkInput(from + days * DAY_MS) });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
      className="space-y-5"
    >
      <Panel
        title="Preview"
        description="How it looks along the bottom of each screen. Long text shrinks to fit."
        actions={
          <Button size="sm" icon={PiPlay} onClick={() => setReplays(replays + 1)}>
            Play again
          </Button>
        }
      >
        <div className="mb-5">
          <Choice
            label="Show on"
            options={SHOW_ON}
            value={draft.screen}
            onChange={(screen) => change({ screen })}
          />
        </div>
        <MessagePreviews key={`${draft.animation}-${replays}`} message={draft} now={now} />
        {isEmpty && <p className="mt-2 text-[13px] text-muted">Type below to see it here.</p>}
      </Panel>

      <Panel title="Message">
        {isNew && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">Start from</span>
            {Object.entries(TEMPLATES).map(([name, template]) => (
              <Button key={name} size="sm" onClick={() => applyTemplate(template)}>
                {name}
              </Button>
            ))}
          </div>
        )}
        <TextEditor
          key={version}
          initialLines={draft.lines}
          look={draft}
          onChange={(lines) => change({ lines })}
        />
        <p className="mt-2 text-[13px] text-muted">
          Up to {MAX_LINES} lines of {MAX_LINE_LENGTH} characters. Select some words to style just
          those. The countdown changes size when all of the text does.
        </p>
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Choice label="Font" options={FONTS} value={draft.font} onChange={(font) => change({ font })} />
          <Choice
            label="Animation"
            options={ANIMATIONS}
            value={draft.animation}
            onChange={(animation) => change({ animation })}
          />
          <Choice
            label="Position"
            options={ALIGNMENTS}
            value={draft.align}
            onChange={(align) => change({ align })}
          />
          <Choice
            label="Background"
            options={BACKGROUNDS}
            value={draft.background}
            onChange={(background) => change({ background })}
          />
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <Switch
            label="Countdown"
            description="Shows the number of days left. It goes down by one at midnight, UK time."
            checked={Boolean(countdown)}
            onChange={(on) => change({ countdown: on ? { name: "", date: "" } : null })}
          />
          {countdown && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Days till">
                <input
                  value={countdown.name}
                  onChange={(e) => change({ countdown: { ...countdown, name: e.target.value } })}
                  placeholder="2027"
                  maxLength={40}
                  required
                  className={inputClass}
                />
              </Field>
              <Field label="Date">
                <input
                  type="date"
                  value={countdown.date}
                  onChange={(e) => setCountdownDate(e.target.value)}
                  required
                  className={inputClass}
                />
              </Field>
            </div>
          )}
        </Panel>

        <Panel>
          <Switch
            label="QR code"
            description="People scan it to open a page, such as an offer or your booking page. Scans are counted."
            checked={link !== null}
            onChange={(on) => change({ link: on ? "https://" : null })}
          />
          {link !== null && (
            <div className="mt-4">
              <Field label="Page to open">
                <input
                  type="url"
                  value={link}
                  onChange={(e) => change({ link: e.target.value })}
                  placeholder="https://studioplt.com/"
                  required
                  className={inputClass}
                />
              </Field>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="When it shows" description="UK time.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts">
            <input
              type="datetime-local"
              value={draft.from}
              onChange={(e) => change({ from: e.target.value })}
              required
              className={inputClass}
            />
          </Field>
          <Field label="Ends">
            <input
              type="datetime-local"
              value={draft.to}
              onChange={(e) => change({ to: e.target.value })}
              required
              className={inputClass}
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-muted">Show for</span>
          {Object.entries(LENGTHS).map(([name, days]) => (
            <Button key={name} size="sm" onClick={() => setLength(days)}>
              {name}
            </Button>
          ))}
        </div>
      </Panel>

      {error && <Notice>{error}</Notice>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Save message"}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
