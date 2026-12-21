import { useState } from "react";
import { inputClass } from "../styles";
import { Button, Field, Notice, PageHeader, Panel } from "../ui";
import useAdminAction from "../useAdminAction";

const MIN_PASSWORD_LENGTH = 10;

function NameForm({ user, onData }) {
  const [name, setName] = useState(user.name);
  const { busy, error, run } = useAdminAction(onData);

  const save = (event) => {
    event.preventDefault();
    run("/account", { method: "PUT", json: { name } }, "Name saved");
  };

  return (
    <Panel title="Your name">
      <form onSubmit={save} className="max-w-sm space-y-4">
        <Field label="Name">
          <input
            autoComplete="name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className={inputClass}
          />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="primary" disabled={busy || name.trim() === user.name}>
          Save name
        </Button>
      </form>
    </Panel>
  );
}

function PasswordForm({ user, onData }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAdminAction(onData);

  const save = async (event) => {
    event.preventDefault();
    const saved = await run(
      "/account/password",
      { method: "PUT", json: { current, password } },
      "Password saved. Other devices are signed out.",
    );
    if (!saved) return;
    setCurrent("");
    setPassword("");
  };

  return (
    <Panel
      title={user.hasPassword ? "Change password" : "Set a password"}
      description={
        user.hasPassword
          ? "You stay signed in here. Other devices are signed out."
          : "You sign in with Google. A password lets you sign in without it too."
      }
    >
      <form onSubmit={save} className="max-w-sm space-y-4">
        {/* Lets password managers save the right email. */}
        <input type="email" autoComplete="username" value={user.email} readOnly hidden />
        {user.hasPassword && (
          <Field label="Current password">
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
              className={inputClass}
            />
          </Field>
        )}
        <Field label={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`}>
          <input
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className={inputClass}
          />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="primary" disabled={busy}>
          Save password
        </Button>
      </form>
    </Panel>
  );
}

export default function AccountPage({ user, onData }) {
  return (
    <>
      <PageHeader title="Your account" description={user.email} />
      <div className="space-y-5">
        <NameForm user={user} onData={onData} />
        <PasswordForm user={user} onData={onData} />
      </div>
    </>
  );
}
