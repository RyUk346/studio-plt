import { useState } from "react";
import { inputClass } from "../styles";
import { Button, Field, Notice, Panel } from "../ui";
import useAdminAction from "../useAdminAction";

const MILESTONES = [
  ["gold", "Gold milestone"],
  ["silver", "Silver milestone"],
  ["bronze", "Bronze milestone"],
];

export default function LeaderboardSettings({ settings, onData }) {
  const [form, setForm] = useState(settings);
  const { busy, error, run } = useAdminAction(onData);

  const change = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  const save = async (event) => {
    event.preventDefault();
    const data = await run(
      "/settings",
      { method: "PUT", json: form },
      "Saved. The screen updates within a minute.",
    );
    if (data) setForm(data.settings);
  };

  return (
    <Panel
      title="Headings and milestones"
      description="The number of visits needed for each club. Members below bronze aren’t shown."
    >
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Heading">
            <input
              value={form.heading}
              onChange={change("heading")}
              maxLength={60}
              required
              className={inputClass}
            />
          </Field>
          <Field label="Subheading">
            <input
              value={form.subheading}
              onChange={change("subheading")}
              maxLength={60}
              className={inputClass}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {MILESTONES.map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                type="number"
                min="1"
                step="1"
                value={form[key]}
                onChange={change(key)}
                required
                className={inputClass}
              />
            </Field>
          ))}
        </div>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Save settings"}
        </Button>
      </form>
    </Panel>
  );
}
