import { useState } from "react";
import { PiPlus } from "react-icons/pi";
import { formatTime } from "../../utils/date";
import { ROUTINE_EXPORT_URL } from "../api";
import CsvUpload from "../CsvUpload";
import { buttonClass, inputClass } from "../styles";
import { useConfirm } from "../feedback";
import { Button, EmptyState, Field, Notice, PageHeader, Panel, Segmented } from "../ui";
import useAdminAction from "../useAdminAction";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const DAY_OPTIONS = Object.fromEntries(DAYS.map((day) => [day, day]));

const today = () => DAYS[(new Date().getDay() + 6) % 7];

function ClassForm({ initial, busy, onSave, onCancel }) {
  const [form, setForm] = useState(initial);
  const change = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(form);
      }}
      className="space-y-4 rounded-xl border border-line-strong bg-raised p-4"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Day">
          <select value={form.dayOfWeek} onChange={change("dayOfWeek")} className={inputClass}>
            {DAYS.map((day) => (
              <option key={day}>{day}</option>
            ))}
          </select>
        </Field>
        <Field label="Start time">
          <input
            type="time"
            value={form.startTime}
            onChange={change("startTime")}
            required
            className={inputClass}
          />
        </Field>
        <Field label="Duration (minutes)">
          <input
            type="number"
            min="1"
            max="600"
            value={form.duration}
            onChange={change("duration")}
            required
            className={inputClass}
          />
        </Field>
        <Field label="Class name">
          <input
            value={form.className}
            onChange={change("className")}
            maxLength={100}
            required
            className={inputClass}
          />
        </Field>
        <Field label="Instructor">
          <input
            value={form.instructor}
            onChange={change("instructor")}
            maxLength={100}
            className={inputClass}
          />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Save class"}
        </Button>
        <Button disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RoutinePreview({ count, classes, currentCount }) {
  return (
    <div className="space-y-1 text-sm text-ink">
      <p>
        {count} classes. They will replace all {currentCount} classes in the current routine.
      </p>
      <p>
        {DAYS.map(
          (day) => `${day.slice(0, 3)} ${classes.filter((c) => c.dayOfWeek === day).length}`,
        ).join(", ")}
      </p>
    </div>
  );
}

export default function ClassesPage({ routine, onData }) {
  const [day, setDay] = useState(today);
  const [editing, setEditing] = useState(null); // class id, "new" or null
  const { busy, error, run } = useAdminAction(onData);
  const confirm = useConfirm();

  const classes = routine.filter((c) => c.dayOfWeek === day);

  const save = async (form) => {
    const isNew = editing === "new";
    const saved = await run(
      isNew ? "/routine" : `/routine/${editing}`,
      { method: isNew ? "POST" : "PUT", json: form },
      "Class saved",
    );
    if (!saved) return;
    setEditing(null);
    setDay(form.dayOfWeek);
  };

  const remove = async (item) => {
    const yes = await confirm({
      title: `Delete ${item.className}?`,
      body: `${item.dayOfWeek} ${formatTime(`2000-01-01T${item.startTime}`)}, every week.`,
      action: "Delete class",
    });
    if (yes) run(`/routine/${item.id}`, { method: "DELETE" }, "Class deleted");
  };

  return (
    <>
      <PageHeader
        title="Classes"
        description="The weekly routine. The screen uses the start time and duration for its countdown."
        actions={
          <>
            <a href={ROUTINE_EXPORT_URL} download className={buttonClass()}>
              Download CSV
            </a>
            <Button variant="primary" icon={PiPlus} onClick={() => setEditing("new")}>
              Add class
            </Button>
          </>
        }
      />
      <div className="space-y-5">
        <Segmented
          label="Day"
          options={DAY_OPTIONS}
          value={day}
          onChange={(name) => {
            setDay(name);
            setEditing(null);
          }}
        />

        {error && <Notice>{error}</Notice>}

        {editing === "new" && (
          <ClassForm
            initial={{
              dayOfWeek: day,
              className: "",
              instructor: "",
              startTime: "",
              duration: 50,
            }}
            busy={busy}
            onSave={save}
            onCancel={() => setEditing(null)}
          />
        )}

        {classes.length === 0 ? (
          <Panel>
            <EmptyState>No classes on {day}.</EmptyState>
          </Panel>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {classes.map((item) => (
              <li key={item.id} className="px-4 py-2.5">
                {editing === item.id ? (
                  <ClassForm
                    initial={item}
                    busy={busy}
                    onSave={save}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="w-20 font-medium text-ink tabular-nums">
                      {formatTime(`2000-01-01T${item.startTime}`)}
                    </span>
                    <span className="min-w-40 flex-1 text-ink">
                      {item.className}
                      {item.instructor && (
                        <span className="text-muted"> with {item.instructor}</span>
                      )}
                    </span>
                    <span className="text-muted">{item.duration} min</span>
                    <span className="flex gap-1">
                      <Button size="sm" disabled={busy} onClick={() => setEditing(item.id)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="danger" disabled={busy} onClick={() => remove(item)}>
                        Delete
                      </Button>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <Panel
          title="Replace the whole routine"
          description="Upload a CSV with the same columns as the download. You’ll see what changes before anything is saved."
        >
          <CsvUpload
            resource="routine"
            buttonLabel="Upload routine CSV"
            confirmLabel="Replace routine"
            renderPreview={(preview) => (
              <RoutinePreview {...preview} currentCount={routine.length} />
            )}
            onImported={(data) => {
              setEditing(null);
              onData(data);
            }}
          />
        </Panel>
      </div>
    </>
  );
}
