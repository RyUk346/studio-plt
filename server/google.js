import crypto from "crypto";

/* "Continue with Google": OpenID Connect, authorization code flow with PKCE.
   Only proves who someone is; server/auth.js decides whether they may enter. */

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

const randomToken = () => crypto.randomBytes(32).toString("base64url");

export function createGoogle({
  clientId,
  clientSecret,
  redirectUri,
  authorizeUrl = AUTHORIZE_URL,
  tokenUrl = TOKEN_URL,
}) {
  // `pending` has to be kept in the visitor's browser until they come back.
  function start(emailHint) {
    const pending = { state: randomToken(), nonce: randomToken(), verifier: randomToken() };
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: crypto.createHash("sha256").update(pending.verifier).digest("base64url"),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    if (emailHint) params.set("login_hint", emailHint);
    return { url: `${authorizeUrl}?${params}`, pending };
  }

  async function finish(code, { nonce, verifier }) {
    const res = await fetch(tokenUrl, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Google refused the sign-in (${res.status})`);

    // The token comes straight from Google over HTTPS, so its signature
    // doesn't need checking (OpenID Connect Core 3.1.3.7), but its claims do.
    const { id_token: idToken } = await res.json();
    const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString());
    if (
      !ISSUERS.includes(claims.iss) ||
      claims.aud !== clientId ||
      claims.nonce !== nonce ||
      !(claims.exp * 1000 > Date.now()) ||
      !claims.sub
    ) {
      throw new Error("Google's reply didn't match this sign-in");
    }
    if (claims.email_verified !== true) throw new Error("That Google email isn't verified");

    return {
      id: claims.sub,
      email: String(claims.email).toLowerCase(),
      name: String(claims.name || claims.email).slice(0, 80),
    };
  }

  return { enabled: Boolean(clientId && clientSecret), start, finish };
}
