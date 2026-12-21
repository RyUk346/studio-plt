import { useMemo, useState } from "react";
import CsvUpload from "../CsvUpload";
import { inputClass } from "../styles";
import { useConfirm } from "../feedback";
import { Button, EmptyState, Notice, PageHeader, Panel } from "../ui";
import useAdminAction from "../useAdminAction";
import LeaderboardSettings from "./LeaderboardSettings";

const formatDate = (ms) =>
  new Date(ms).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/London",
  });

function ChangeList({ title, items, describe }) {
  if (!items.length) return null;
  return (
    <details className="text-sm text-ink">
      <summary className="cursor-pointer font-medium">
        {title} ({items.length})
      </summary>
      <ul className="mt-2 max-h-48 list-disc overflow-y-auto pl-5">
        {items.map((item, i) => (
          <li key={i}>{describe(item)}</li>
        ))}
      </ul>
    </details>
  );
}

function LeaderboardPreview({ count, changes }) {
  const visits = (item) => `${item.name}: ${item.visits} visits`;
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink">
        {count} members: {changes.changed} with a new visit count, {changes.added.length} new,{" "}
        {changes.unchanged} unchanged.
      </p>
      <ChangeList title="New members" items={changes.added} describe={visits} />
      <ChangeList title="No longer in the file" items={changes.removed} describe={visits} />
      <ChangeList
        title="Visit count went down"
        items={changes.decreased}
        describe={(item) => `${item.name}: ${item.from} to ${item.to}`}
      />
    </div>
  );
}

export default function LeaderboardPage({ members, uploads, settings, onData }) {
  const [search, setSearch] = useState("");
  const { busy, error, run } = useAdminAction(onData);
  const confirm = useConfirm();
  const [current, previous] = uploads;

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return members.filter((m) =>
      `${m.firstName} ${m.lastName}`.toLowerCase().includes(term),
    );
  }, [members, search]);

  const onScreen = members.filter((m) => m.visits >= settings.bronze).length;

  const undo = async () => {
    const yes = await confirm({
      title: "Undo the last upload?",
      body: `The screen goes back to “${previous.filename}” (${previous.memberCount} members). The current list is deleted.`,
      action: "Undo upload",
    });
    if (!yes) return;
    run(
      "/leaderboard/undo",
      { method: "POST", json: { uploadId: current.id } },
      "Previous list is back",
    );
  };

  return (
    <>
      <PageHeader
        title="Leaderboard"
        description={
          current
            ? `${members.length} members, ${onScreen} on screen. Last updated ${formatDate(current.uploadedAt)}.`
            : "No members yet. Upload the attendance report from Momence."
        }
        actions={
          previous && (
            <Button disabled={busy} onClick={undo}>
              Undo last upload
            </Button>
          )
        }
      />
      <div className="space-y-5">
        {error && <Notice>{error}</Notice>}
        <Panel
          title="Update visit counts"
          description="Use the attendance report from Momence. You’ll see what changes before anything is saved."
        >
          <CsvUpload
            resource="leaderboard"
            buttonLabel="Upload Momence CSV"
            confirmLabel="Update leaderboard"
            renderPreview={(preview) => <LeaderboardPreview {...preview} />}
            onImported={onData}
          />
        </Panel>
        <LeaderboardSettings settings={settings} onData={onData} />
        {members.length > 0 && (
          <Panel title="Members">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search members"
              aria-label="Search members"
              className={`${inputClass} sm:max-w-xs`}
            />
            <div className="mt-3 max-h-96 overflow-y-auto rounded-lg border border-line">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-raised text-ink">
                  <tr>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 text-right font-medium">Visits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-ink">
                  {matches.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-1.5">
                        {m.firstName} {m.lastName}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{m.visits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {matches.length === 0 && <EmptyState>No members match.</EmptyState>}
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}
