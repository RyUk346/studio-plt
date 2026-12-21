import { useEffect, useState } from "react";
import { FcGoogle } from "react-icons/fc";
import { adminRequest } from "./api";
import { inputClass } from "./styles";
import { Button, Field, Notice } from "./ui";

const MIN_PASSWORD_LENGTH = 10;
const RESEND_SECONDS = 60;

// Reasons the server sends back after a Google sign-in that didn't work.
const GOOGLE_PROBLEMS = {
  "no-account":
    "That Google account isn't linked to an admin account. Ask the master admin for an invitation.",
  "wrong-email": "Use the Google account for the invited email, or choose a password instead.",
  "invite-gone":
    "This invitation has expired or was already used. Ask the master admin for a new one.",
  disabled: "This account is switched off. Ask the master admin.",
  cancelled: "Google sign-in was cancelled.",
  failed: "Google sign-in didn't work. Please try again.",
};

// Runs a request, tracking whether it's busy and what went wrong.
function useRequest(initialError = "") {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function Card({ title, children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-surface p-6">
        <h1 className="text-xl font-semibold text-ink">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function PasswordField({ label = "Password", isNew = false, ...props }) {
  return (
    <Field label={isNew ? `${label} (at least ${MIN_PASSWORD_LENGTH} characters)` : label}>
      <input
        type="password"
        autoComplete={isNew ? "new-password" : "current-password"}
        minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
        required
        className={inputClass}
        {...props}
      />
    </Field>
  );
}

function GoogleButton({ invite, run, busy }) {
  const start = () =>
    run(async () => {
      const { url } = await adminRequest("/google/start", { method: "POST", json: { invite } });
      window.location.assign(url);
    });

  return (
    <>
      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
      <Button onClick={start} disabled={busy} className="w-full gap-2">
        <FcGoogle className="text-lg" aria-hidden="true" />
        Continue with Google
      </Button>
    </>
  );
}

function SignIn({ options, googleProblem, email, setEmail, onForgot, onSignedIn }) {
  const [password, setPassword] = useState("");
  const { busy, error, run } = useRequest(googleProblem);

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      await adminRequest("/login", { method: "POST", json: { email, password } });
      await onSignedIn();
    });
  };

  return (
    <Card title="Studio PLT screen admin">
      {options && !options.ready && (
        <Notice>There is no master admin yet. On the server, run: npm run admin:master</Notice>
      )}
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
            className={inputClass}
          />
        </Field>
        <PasswordField value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <button
        type="button"
        onClick={onForgot}
        className="cursor-pointer text-sm text-ink underline underline-offset-2 hover:text-ink"
      >
        Forgot password?
      </button>
      {options?.google && <GoogleButton run={run} busy={busy} />}
    </Card>
  );
}

function ForgotPassword({ email, setEmail, onBack, onSignedIn }) {
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useRequest();

  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const sendCode = () =>
    run(async () => {
      await adminRequest("/password/code", { method: "POST", json: { email } });
      setSent(true);
      setCode("");
      setWait(RESEND_SECONDS);
    });

  const submit = (event) => {
    event.preventDefault();
    if (!sent) return sendCode();
    return run(async () => {
      await adminRequest("/password/reset", { method: "POST", json: { email, code, password } });
      await onSignedIn();
    });
  };

  return (
    <Card title={sent ? "Enter your code" : "Forgot password"}>
      <p className="text-sm text-muted">
        {sent
          ? `If ${email} has an account, a 6-digit code is on its way. It works for 10 minutes.`
          : "We'll email you a 6-digit code to choose a new password."}
      </p>
      <form onSubmit={submit} className="space-y-4">
        {sent ? (
          <>
            <Field label="Code">
              <input
                key="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\s*(\d\s*){6}"
                title="The 6 digits from the email"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                autoFocus
                className={`${inputClass} text-lg tracking-widest`}
              />
            </Field>
            <PasswordField
              label="New password"
              isNew
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </>
        ) : (
          <Field label="Email">
            <input
              key="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              className={inputClass}
            />
          </Field>
        )}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          {sent ? "Save and sign in" : "Send code"}
        </Button>
      </form>
      <div className="flex justify-between gap-2">
        <Button onClick={onBack}>Back to sign in</Button>
        {sent && (
          <Button onClick={sendCode} disabled={busy || wait > 0}>
            {wait > 0 ? `New code in ${wait}s` : "Send a new code"}
          </Button>
        )}
      </div>
    </Card>
  );
}

function AcceptInvite({ token, options, googleProblem, onSignedIn }) {
  const [email, setEmail] = useState("");
  const [gone, setGone] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useRequest(googleProblem);

  useEffect(() => {
    adminRequest("/invite", { method: "POST", json: { token } }).then(
      (invite) => setEmail(invite.email),
      (err) => setGone(err.message),
    );
  }, [token]);

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      await adminRequest("/invite/accept", { method: "POST", json: { token, name, password } });
      await onSignedIn();
    });
  };

  if (gone) {
    return (
      <Card title="Invitation">
        <Notice>{gone}</Notice>
        <Button onClick={() => onSignedIn()}>Go to sign in</Button>
      </Card>
    );
  }

  return (
    <Card title="Set up your account">
      <p className="text-sm text-muted">
        {email ? (
          <>
            You&apos;ll help manage the Studio PLT screen as{" "}
            <strong className="break-words">{email}</strong>.
          </>
        ) : (
          "Checking your invitation…"
        )}
      </p>
      <form onSubmit={submit} className="space-y-4">
        {/* Lets password managers save the right email. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <Field label="Your name">
          <input
            autoComplete="name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
            className={inputClass}
          />
        </Field>
        <PasswordField isNew value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="primary" disabled={busy || !email} className="w-full">
          {busy ? "Saving…" : "Create account"}
        </Button>
      </form>
      {options?.google && <GoogleButton invite={token} run={run} busy={busy || !email} />}
    </Card>
  );
}

/* Everything a visitor can do. Shows the invitation when there is one. */
export default function AuthScreens({ invite, googleResult, onSignedIn }) {
  const [options, setOptions] = useState(null);
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState("");
  const googleProblem = googleResult
    ? GOOGLE_PROBLEMS[googleResult] || GOOGLE_PROBLEMS.failed
    : "";

  useEffect(() => {
    // If this fails, the email and password form still works.
    adminRequest("/auth").then(setOptions, () => {});
  }, []);

  if (invite) {
    return (
      <AcceptInvite
        key={invite}
        token={invite}
        options={options}
        googleProblem={googleProblem}
        onSignedIn={onSignedIn}
      />
    );
  }
  if (forgot) {
    return (
      <ForgotPassword
        email={email}
        setEmail={setEmail}
        onBack={() => setForgot(false)}
        onSignedIn={onSignedIn}
      />
    );
  }
  return (
    <SignIn
      options={options}
      googleProblem={googleProblem}
      email={email}
      setEmail={setEmail}
      onForgot={() => setForgot(true)}
      onSignedIn={onSignedIn}
    />
  );
}
