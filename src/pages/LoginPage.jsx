import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { API_BASE } from "../utils/api";

export default function LoginPage() {
  const [params] = useSearchParams();

  useEffect(() => {
    const token = params.get("token");

    if (token) {
      // `screen` picks the page to open afterwards.
      const query = new URLSearchParams({ token, screen: params.get("screen") ?? "" });
      window.location.href = `${API_BASE}/server-login?${query}`;
    }
  }, [params]);

  return (
    <div className="flex h-screen items-center justify-center bg-black text-white">
      <div className="text-center">
        <h1 className="text-3xl font-bold">Screen Locked</h1>
        <p className="mt-2 text-white/60">
          Waiting for device authorization...
        </p>
      </div>
    </div>
  );
}
