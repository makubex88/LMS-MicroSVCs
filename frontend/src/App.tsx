import { useState } from "react";
import { BrowserRouter, Routes, Route, Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { api, setToken, setRoles, clearAuth } from "./api/client";
import CoursesPage from "./pages/CoursesPage";
import CourseDetailPage from "./pages/CourseDetailPage";

export default function App() {
  const [session, setSession] = useState<{ email: string; roles: string[] } | null>(null);

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="bg-slate-900 text-white px-6 py-4 flex justify-between items-center">
          <Link to="/" className="text-lg font-semibold">LMS</Link>
          {session && (
            <div className="flex items-center gap-4">
              <span className="text-sm text-slate-300">{session.email} · {session.roles.join(", ")}</span>
              <button
                className="text-sm bg-slate-700 hover:bg-slate-600 rounded px-3 py-1"
                onClick={() => { clearAuth(); setSession(null); }}>
                Log out
              </button>
            </div>
          )}
        </header>
        <main className="max-w-3xl mx-auto p-6">
          {!session ? (
            <Login onAuthed={setSession} />
          ) : (
            <Routes>
              <Route path="/" element={<CoursesPage />} />
              <Route path="/course/:id" element={<CourseDetailPage />} />
            </Routes>
          )}
        </main>
      </div>
    </BrowserRouter>
  );
}

function Login({ onAuthed }: { onAuthed: (s: { email: string; roles: string[] }) => void }) {
  const [email, setEmail] = useState("student@lms.dev");
  const [password, setPassword] = useState("Passw0rd!");
  const login = useMutation({
    mutationFn: () => api.login(email, password),
    onSuccess: (r) => { setToken(r.token); setRoles(r.roles); onAuthed({ email: r.email, roles: r.roles }); }
  });
  return (
    <div className="max-w-sm mx-auto mt-16 space-y-3">
      <h2 className="text-xl font-semibold">Sign in</h2>
      <p className="text-xs text-slate-500">Seeded accounts (all Passw0rd!):<br/>admin@lms.dev · instructor@lms.dev · student@lms.dev</p>
      <input className="w-full border rounded px-3 py-2" value={email} onChange={e => setEmail(e.target.value)} />
      <input className="w-full border rounded px-3 py-2" type="password" value={password} onChange={e => setPassword(e.target.value)} />
      <button className="w-full bg-slate-900 text-white rounded py-2" onClick={() => login.mutate()}>
        {login.isPending ? "..." : "Log in"}
      </button>
      {login.isError && <p className="text-red-600 text-sm">{String(login.error)}</p>}
    </div>
  );
}
