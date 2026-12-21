// In development Vite proxies /api to the server; in production the app and
// its API share the same base path.
const ADMIN_API = `${
  import.meta.env.DEV ? "" : import.meta.env.BASE_URL.replace(/\/$/, "")
}/api/admin`;

export const ROUTINE_EXPORT_URL = `${ADMIN_API}/routine/export`;

export async function adminRequest(path, { method = "GET", json, csv } = {}) {
  const options = { method, headers: {} };
  if (json !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(json);
  } else if (csv !== undefined) {
    options.headers["Content-Type"] = "text/csv";
    options.body = csv;
  }

  let res;
  try {
    res = await fetch(`${ADMIN_API}${path}`, options);
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.");
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = new Error(data?.error || `The server returned an error (${res.status}).`);
    error.status = res.status;
    throw error;
  }
  return data;
}
