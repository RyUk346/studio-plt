import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";

import LoginPage from "./pages/LoginPage";
import NotFound from "./pages/NotFound";
import StudioScreen from "./pages/StudioScreen";
import ScheduleBoard from "./component/ScheduleBoard";

// Loaded on demand so the in-store screen never downloads the admin panel.
const AdminPage = lazy(() => import("./admin/AdminPage"));

export default function App() {
  return (
    <BrowserRouter basename="/studio-plt">
      <Routes>
        <Route path="/Layer1" element={<ScheduleBoard />} />
        <Route path="/Studio" element={<StudioScreen />} />
        <Route path="/Login" element={<LoginPage />} />
        <Route
          path="/Admin/*"
          element={
            <Suspense fallback={null}>
              <AdminPage />
            </Suspense>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
