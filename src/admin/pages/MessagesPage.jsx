import { useState } from "react";
import { PiPlus } from "react-icons/pi";
import { useLocation, useNavigate } from "react-router-dom";
import { SCREENS } from "../../../server/messageOptions";
import { formatUkRange } from "../../utils/ukTime";
import useNow from "../../hooks/useNow";
import MessageEditor from "../MessageEditor";
import { MessagePreviews } from "../MessagePreview";
import { useConfirm } from "../feedback";
import { blankDraft, currentOn, draftFrom, payloadFrom } from "../messageDraft";
import { Badge, Button, EmptyState, Notice, PageHeader, Panel } from "../ui";
import useAdminAction from "../useAdminAction";

const titleOf = ({ lines, countdown }) =>
  lines.map((line) => line.map((piece) => piece.text).join("")).join(" ") ||
  `Countdown to ${countdown?.name}`;

function StatusBadge({ message, messages, now }) {
  const showing = Object.keys(SCREENS).filter((s) => currentOn(messages, s, now) === message);
  if (showing.length) {
    return (
      <Badge tone="success">
        On {showing.length > 1 ? "both screens" : SCREENS[showing[0]]} now
      </Badge>
    );
  }
  if (message.to <= now) return <Badge>Ended</Badge>;
  if (message.from > now) return <Badge tone="warn">Scheduled</Badge>;
  return <Badge>Hidden by a newer message</Badge>;
}

export default function MessagesPage({ messages, clockSkew, onData }) {
  const now = useNow(10_000) + clockSkew;
  const { busy, error, run } = useAdminAction(onData);
  const confirm = useConfirm();
  const navigate = useNavigate();
  // Other pages can open the editor with a message already written.
  const prepared = useLocation().state?.draft;
  const [editing, setEditing] = useState(() =>
    prepared ? { id: null, draft: { ...blankDraft(now), ...prepared } } : null,
  );

  const close = () => {
    setEditing(null);
    if (prepared) navigate(".", { replace: true, state: null });
  };

  const save = async (draft) => {
    const { id } = editing;
    const saved = await run(
      id ? `/messages/${id}` : "/messages",
      { method: id ? "PUT" : "POST", json: payloadFrom(draft) },
      "Message saved",
    );
    if (saved) close();
  };

  const copy = (message) => {
    const draft = draftFrom(message);
    const { from, to } = blankDraft(now);
    setEditing({ id: null, draft: { ...draft, from, to } });
  };

  const stop = async (message) => {
    const yes = await confirm({
      title: `Take this message off ${message.screen === "both" ? "both screens" : "the screen"}?`,
      body: titleOf(message),
      action: "Take off",
    });
    if (yes) run(`/messages/${message.id}/stop`, { method: "POST" }, "Taken off the screen");
  };

  const remove = async (message) => {
    const yes = await confirm({
      title: "Delete this message?",
      body: titleOf(message),
      action: "Delete",
    });
    if (yes) run(`/messages/${message.id}`, { method: "DELETE" }, "Message deleted");
  };

  if (editing) {
    return (
      <>
        <PageHeader title={editing.id ? "Edit message" : "New message"} />
        <MessageEditor
          initial={editing.draft}
          isNew={!editing.id}
          now={now}
          busy={busy}
          error={error}
          onSave={save}
          onCancel={close}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Messages"
        description="Text along the bottom of the reception and studio screens. If two overlap on the same screen, the one that starts later shows."
        actions={
          <Button
            variant="primary"
            icon={PiPlus}
            onClick={() => setEditing({ id: null, draft: blankDraft(now) })}
          >
            New message
          </Button>
        }
      />
      {error && (
        <div className="mb-5">
          <Notice>{error}</Notice>
        </div>
      )}
      {messages.length === 0 && (
        <Panel>
          <EmptyState>No messages yet.</EmptyState>
        </Panel>
      )}
      <ul className="space-y-4">
        {messages.map((message) => (
          <li key={message.id}>
            <Panel>
              <MessagePreviews message={message} now={Math.min(now, message.to - 1)} />
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <StatusBadge message={message} messages={messages} now={now} />
                <span className="text-[13px] text-muted">
                  {formatUkRange(message.from, message.to)}
                </span>
                {message.link && (
                  <span className="text-[13px] text-muted">
                    {message.scans} {message.scans === 1 ? "scan" : "scans"}
                  </span>
                )}
                <span className="ml-auto flex flex-wrap gap-1">
                  {message.to > now ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => setEditing({ id: message.id, draft: draftFrom(message) })}
                    >
                      Edit
                    </Button>
                  ) : (
                    <Button size="sm" disabled={busy} onClick={() => copy(message)}>
                      Use again
                    </Button>
                  )}
                  {message.from <= now && message.to > now && (
                    <Button size="sm" disabled={busy} onClick={() => stop(message)}>
                      Take off now
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => remove(message)}
                  >
                    Delete
                  </Button>
                </span>
              </div>
            </Panel>
          </li>
        ))}
      </ul>
    </>
  );
}
