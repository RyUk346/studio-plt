import { useState } from "react";
import { adminRequest } from "./api";
import { useToast } from "./feedback";

/* Sends a change, then passes on the fresh admin data that comes back.
   `run` returns that data, or null if it failed (the reason is in `error`). */
export default function useAdminAction(onData) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (path, options, done) => {
    setBusy(true);
    setError("");
    try {
      const data = await adminRequest(path, options);
      onData(data);
      if (done) toast(done);
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  return { busy, error, run };
}
