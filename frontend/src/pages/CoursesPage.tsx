import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, hasRole } from "../api/client";

export default function CoursesPage() {
  const qc = useQueryClient();
  const isAdmin = hasRole("Admin");
  const canAuthor = hasRole("Instructor") || isAdmin;
  const { data, isLoading } = useQuery({ queryKey: ["courses"], queryFn: api.courses });
  const enroll = useMutation({
    mutationFn: (id: string) => api.enroll(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["courses"] })
  });
  const del = useMutation({
    mutationFn: (id: string) => api.deleteCourse(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["courses"] })
  });
  if (isLoading) return <p>Loading…</p>;
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-semibold">Courses</h2>
        {isAdmin && <AdminBadge />}
      </div>

      {canAuthor && <NewCourseForm />}

      {data?.map(c => (
        <div key={c.id} className="bg-white rounded-lg shadow p-4 flex justify-between items-start">
          <div>
            <Link to={`/course/${c.id}`} className="font-semibold hover:underline">{c.title}</Link>
            <p className="text-sm text-slate-500">{c.description}</p>
            <p className="text-xs text-slate-400 mt-1">{c.lessons?.length ?? 0} lessons</p>
          </div>
          <div className="flex gap-2">
            <button className="bg-slate-900 text-white text-sm rounded px-3 py-1"
              onClick={() => enroll.mutate(c.id)}>
              {enroll.isPending ? "…" : "Enroll"}
            </button>
            {isAdmin && (
              <button className="bg-red-600 text-white text-sm rounded px-3 py-1"
                onClick={() => del.mutate(c.id)}>
                {del.isPending ? "…" : "Delete"}
              </button>
            )}
          </div>
        </div>
      ))}
      {isAdmin && <AdminEnrollments />}
    </div>
  );
}

function NewCourseForm() {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const create = useMutation({
    mutationFn: () => api.createCourse({ title, description }),
    onSuccess: () => { setTitle(""); setDescription(""); qc.invalidateQueries({ queryKey: ["courses"] }); }
  });
  return (
    <div className="bg-white rounded-lg shadow p-4 border-l-4 border-indigo-400">
      <h3 className="font-semibold text-sm mb-2">New course</h3>
      <div className="flex flex-col sm:flex-row gap-2">
        <input className="border rounded px-3 py-2 flex-1" placeholder="Title"
          value={title} onChange={e => setTitle(e.target.value)} />
        <input className="border rounded px-3 py-2 flex-1" placeholder="Description"
          value={description} onChange={e => setDescription(e.target.value)} />
        <button className="bg-indigo-600 text-white rounded px-4 py-2 text-sm disabled:opacity-50"
          disabled={!title || create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? "…" : "Create"}
        </button>
      </div>
      {create.isError && <p className="text-red-600 text-xs mt-1">{String(create.error)}</p>}
    </div>
  );
}

function AdminBadge() {
  return <span className="text-xs rounded px-2 py-0.5 bg-amber-100 text-amber-800">Admin view</span>;
}

// Admin-only: platform-wide enrollment list (hits the Admin-gated endpoint).
function AdminEnrollments() {
  const { data } = useQuery({ queryKey: ["enrollments"], queryFn: api.enrollments });
  return (
    <div className="bg-white rounded-lg shadow p-4 mt-6">
      <h3 className="font-semibold mb-2">All enrollments ({data?.length ?? 0})</h3>
      {(!data || data.length === 0) && <p className="text-sm text-slate-400">None yet.</p>}
      <ul className="text-xs text-slate-600 space-y-1">
        {data?.map(e => (
          <li key={e.id}>{e.studentId.slice(0, 8)}… → course {e.courseId.slice(0, 8)}… · {new Date(e.enrolledAt).toLocaleString()}</li>
        ))}
      </ul>
    </div>
  );
}
