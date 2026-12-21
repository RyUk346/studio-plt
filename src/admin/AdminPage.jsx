import "@fontsource-variable/geist";
import { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import "./admin.css";
import { adminRequest } from "./api";
import AuthScreens from "./AuthScreens";
import FeedbackProvider from "./FeedbackProvider";
import AccountPage from "./pages/AccountPage";
import ClassesPage from "./pages/ClassesPage";
import LeaderboardPage from "./pages/LeaderboardPage";
import MessagesPage from "./pages/MessagesPage";
import OverviewPage from "./pages/OverviewPage";
import TeamPage from "./pages/TeamPage";
import Shell from "./Shell";
import { Notice } from "./ui";

// Invitation links end in #invite=…, and Google sends people back with ?google=…
function readAddress() {
  return {
    invite: new URLSearchParams(window.location.hash.slice(1)).get("invite"),
    googleResult: new URLSearchParams(window.location.search).get("google"),
  };
}

export default function AdminPage() {
  const [status, setStatus] = useState("loading"); // loading | signedOut | ready | error
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [address, setAddress] = useState(readAddress);

  // Every admin request returns the full, fresh state.
  const applyData = useCallback((overview) => {
    setData({ ...overview, clockSkew: overview.now - Date.now() });
  }, []);

  const load = useCallback(
    () =>
      adminRequest("/overview").then(
        (overview) => {
          applyData(overview);
          setStatus("ready");
        },
        (err) => {
          setError(err.message);
          setStatus(err.status === 401 ? "signedOut" : "error");
        },
      ),
    [applyData],
  );

  useEffect(() => {
    load();
  }, [load]);

  // The admin theme only applies while the admin panel is open.
  useEffect(() => {
    document.documentElement.classList.add("admin");
    return () => document.documentElement.classList.remove("admin");
  }, []);

  // Opening an invitation link in a tab that's already here only changes the #.
  useEffect(() => {
    const update = () => setAddress(readAddress());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);

  const signedIn = async () => {
    await load();
    window.history.replaceState(null, "", window.location.pathname);
    setAddress(readAddress());
  };

  const signOut = async () => {
    try {
      await adminRequest("/logout", { method: "POST" });
      setData(null);
      setStatus("signedOut");
    } catch (err) {
      window.alert(err.message);
    }
  };

  if (address.invite || status === "signedOut") {
    return <AuthScreens {...address} onSignedIn={signedIn} />;
  }

  if (status !== "ready") {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        {status === "error" ? <Notice>{error}</Notice> : "Loading…"}
      </main>
    );
  }

  const page = { ...data, onData: applyData };
  return (
    <FeedbackProvider>
      <Shell user={data.user} onSignOut={signOut}>
        <Routes>
          <Route index element={<OverviewPage {...page} />} />
          <Route path="messages" element={<MessagesPage {...page} />} />
          <Route path="leaderboard" element={<LeaderboardPage {...page} />} />
          <Route path="classes" element={<ClassesPage {...page} />} />
          {data.team && <Route path="team" element={<TeamPage {...page} />} />}
          <Route path="account" element={<AccountPage {...page} />} />
          <Route path="*" element={<Navigate to="/Admin" replace />} />
        </Routes>
      </Shell>
    </FeedbackProvider>
  );
}
