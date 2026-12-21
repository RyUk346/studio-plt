import { useState } from "react";
import { inputClass } from "../styles";
import { useConfirm } from "../feedback";
import { Button, Field, Notice, PageHeader, Panel } from "../ui";
import useAdminAction from "../useAdminAction";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

function CopyLink({ link }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      window.prompt("Copy this link:", link);
    }
  };

  return (
    <div className="mt-2 flex gap-2">
      <input
        readOnly
        aria-label="Invitation link"
        value={link}
        onFocus={(e) => e.target.select()}
        className={inputClass}
      />
      <Button onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
    </div>
  );
}

function Invited({ email, link, emailed, emailEnabled }) {
  let text = `Email isn't set up, so send this link to ${email} yourself. It's only shown once:`;
  if (emailed) text = `Invitation emailed to ${email}. You can also send them this link:`;
  else if (emailEnabled) {
    text = `The email to ${email} couldn't be sent. Send them this link yourself, it's only shown once:`;
  }
  return (
    <Notice tone={emailed || !emailEnabled ? "success" : "error"}>
      {text}
      <CopyLink key={link} link={link} />
    </Notice>
  );
}

function Person({ title, details, children }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-sm">
      <div className="min-w-48 flex-1">
        <p className="break-words text-ink">{title}</p>
        <p className="mt-0.5 break-words text-muted">{details}</p>
      </div>
      <span className="flex gap-1">{children}</span>
    </li>
  );
}

export default function TeamPage({ team, now, onData }) {
  const [email, setEmail] = useState("");
  const [invited, setInvited] = useState(null); // { email, link, emailed }
  const { busy, error, run } = useAdminAction(onData);
  const confirm = useConfirm();

  const send = async (path, options, done) => {
    const data = await run(path, options, done);
    if (data) setInvited(data.invited ?? null);
    return data;
  };

  const invite = (address) =>
    send("/team/invites", { method: "POST", json: { email: address } });

  const submit = async (event) => {
    event.preventDefault();
    if (await invite(email)) setEmail("");
  };

  const cancelInvite = async ({ id, email: address }) => {
    const yes = await confirm({
      title: "Cancel this invitation?",
      body: `The link sent to ${address} will stop working.`,
      action: "Cancel invitation",
    });
    if (yes) send(`/team/invites/${id}`, { method: "DELETE" }, "Invitation cancelled");
  };

  const setDisabled = async (user) => {
    const turnOff = !user.disabled;
    if (turnOff) {
      const yes = await confirm({
        title: `Switch off ${user.name}’s account?`,
        body: "They’ll be signed out straight away.",
        action: "Switch off",
      });
      if (!yes) return;
    }
    send(
      `/team/users/${user.id}`,
      { method: "PUT", json: { disabled: turnOff } },
      turnOff ? "Account switched off" : "Account switched on",
    );
  };

  const remove = async (user) => {
    const yes = await confirm({
      title: `Remove ${user.name}?`,
      body: `${user.email} will need a new invitation to come back.`,
      action: "Remove",
    });
    if (yes) send(`/team/users/${user.id}`, { method: "DELETE" }, "Account removed");
  };

  const nameOf = (user) => {
    if (user.role === "master") return `${user.name} (master admin)`;
    return user.disabled ? `${user.name} (switched off)` : user.name;
  };

  const detailsOf = (user) =>
    [
      user.email,
      user.lastLoginAt ? `signed in ${dateTime.format(user.lastLoginAt)}` : "never signed in",
      user.google && "uses Google",
    ]
      .filter(Boolean)
      .join(", ");

  return (
    <>
      <PageHeader
        title="Team"
        description="Staff can change everything except the team. Only the master admin sees this page."
      />
      <Panel>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="min-w-60 flex-1">
          <Field label="Invite staff by email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
              className={inputClass}
            />
          </Field>
        </div>
        <Button type="submit" variant="primary" disabled={busy}>
          Invite
        </Button>
      </form>

      <div className="mt-4 space-y-3 empty:hidden">
        {error && <Notice>{error}</Notice>}
        {invited && <Invited {...invited} emailEnabled={team.emailEnabled} />}
      </div>

      <ul className="mt-5 divide-y divide-line rounded-lg border border-line">
        {team.users.map((user) => (
          <Person key={user.id} title={nameOf(user)} details={detailsOf(user)}>
            {user.role === "staff" && (
              <>
                <Button disabled={busy} onClick={() => setDisabled(user)}>
                  {user.disabled ? "Switch on" : "Switch off"}
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => remove(user)}>
                  Remove
                </Button>
              </>
            )}
          </Person>
        ))}
        {team.invites.map((item) => (
          <Person
            key={`invite-${item.id}`}
            title={item.email}
            details={
              item.expiresAt > now
                ? `Invited, link works until ${dateTime.format(item.expiresAt)}`
                : "Invitation expired"
            }
          >
            <Button disabled={busy} onClick={() => invite(item.email)}>
              New link
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => cancelInvite(item)}>
              Cancel
            </Button>
          </Person>
        ))}
      </ul>
      </Panel>
    </>
  );
}
