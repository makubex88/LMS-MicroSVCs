import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, hasRole, type Quiz } from "../api/client";
import { useState } from "react";

export default function CourseDetailPage() {
  const { id } = useParams();
  const canAuthor = hasRole("Instructor") || hasRole("Admin");
  const { data: course, isLoading } = useQuery({
    queryKey: ["course", id], queryFn: () => api.course(id!)
  });
  if (isLoading) return <p>Loading…</p>;
  if (!course) return <p>Not found.</p>;
  return (
    <div className="space-y-6">
      <Link to="/" className="text-sm text-slate-500 hover:underline">← Courses</Link>
      <div>
        <h2 className="text-xl font-semibold">{course.title}</h2>
        <p className="text-slate-500">{course.description}</p>
      </div>

      {canAuthor && <NewLessonForm courseId={course.id} />}

      {course.lessons.sort((a, b) => a.order - b.order).map(l => (
        <div key={l.id} className="bg-white rounded-lg shadow p-4 space-y-3">
          <div className="flex justify-between">
            <h3 className="font-semibold">{l.order}. {l.title}</h3>
            <span className="text-xs rounded px-2 py-0.5 bg-slate-100">{l.status}</span>
          </div>
          {l.contentBlobUri && <p className="text-xs text-slate-400 break-all">content: {l.contentBlobUri}</p>}
          {l.quizzes.map(q => <QuizBlock key={q.id} quiz={q} />)}
          {canAuthor && (
            <div className="border-t pt-3 space-y-3">
              <UploadContent lessonId={l.id} />
              <NewQuizForm lessonId={l.id} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function QuizBlock({ quiz }: { quiz: Quiz }) {
  const [answers, setAnswers] = useState<number[]>(() => quiz.questions.map(() => -1));
  const [result, setResult] = useState<string | null>(null);

  async function submit() {
    const r = await api.attempt(quiz.id, answers);
    setResult(`Score ${r.score}% (${r.correct}/${r.total})`);
  }

  return (
    <div className="border-t pt-3">
      <p className="font-medium text-sm mb-2">Quiz: {quiz.title}</p>
      {quiz.questions.map((qn, qi) => {
        const choices: string[] = JSON.parse(qn.choicesJson);
        return (
          <div key={qn.id} className="mb-2">
            <p className="text-sm">{qn.text}</p>
            <div className="flex gap-2 flex-wrap mt-1">
              {choices.map((ch, ci) => (
                <button key={ci}
                  className={`text-xs rounded px-2 py-1 border ${answers[qi] === ci ? "bg-slate-900 text-white" : "bg-white"}`}
                  onClick={() => setAnswers(a => a.map((v, i) => i === qi ? ci : v))}>
                  {ch}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <button className="bg-emerald-600 text-white text-sm rounded px-3 py-1 mt-1" onClick={submit}>Submit</button>
      {result && <p className="text-sm font-semibold mt-2">{result}</p>}
    </div>
  );
}

/* ---------------- Authoring (Instructor/Admin) ---------------- */

function NewLessonForm({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [order, setOrder] = useState(1);
  const add = useMutation({
    mutationFn: () => api.createLesson(courseId, { title, order }),
    onSuccess: () => { setTitle(""); setOrder(o => o + 1); qc.invalidateQueries({ queryKey: ["course", courseId] }); }
  });
  return (
    <div className="bg-white rounded-lg shadow p-4 border-l-4 border-indigo-400">
      <h3 className="font-semibold text-sm mb-2">Add lesson</h3>
      <div className="flex gap-2">
        <input className="border rounded px-3 py-2 w-16" type="number" value={order}
          onChange={e => setOrder(Number(e.target.value))} />
        <input className="border rounded px-3 py-2 flex-1" placeholder="Lesson title"
          value={title} onChange={e => setTitle(e.target.value)} />
        <button className="bg-indigo-600 text-white rounded px-4 py-2 text-sm disabled:opacity-50"
          disabled={!title || add.isPending} onClick={() => add.mutate()}>
          {add.isPending ? "…" : "Add"}
        </button>
      </div>
      {add.isError && <p className="text-red-600 text-xs mt-1">{String(add.error)}</p>}
    </div>
  );
}

function UploadContent({ lessonId }: { lessonId: string }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const up = useMutation({
    mutationFn: () => api.uploadContent(lessonId, file!),
    onSuccess: () => {
      setFile(null);
      qc.invalidateQueries({ queryKey: ["course"] });
      // The Worker flips the lesson to "Ready" asynchronously — refetch shortly after to catch it.
      setTimeout(() => qc.invalidateQueries({ queryKey: ["course"] }), 2000);
    }
  });
  return (
    <div className="flex items-center gap-2">
      <input type="file" className="text-xs"
        onChange={e => setFile(e.target.files?.[0] ?? null)} />
      <button className="bg-slate-700 text-white text-xs rounded px-3 py-1 disabled:opacity-50"
        disabled={!file || up.isPending} onClick={() => up.mutate()}>
        {up.isPending ? "Uploading…" : "Upload content → Azurite"}
      </button>
      {up.isSuccess && <span className="text-emerald-600 text-xs">uploaded · marking Ready…</span>}
      {up.isError && <span className="text-red-600 text-xs">{String(up.error)}</span>}
    </div>
  );
}

type QDraft = { text: string; choices: string; correctIndex: number };

function NewQuizForm({ lessonId }: { lessonId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState<QDraft[]>([{ text: "", choices: "", correctIndex: 0 }]);

  const create = useMutation({
    mutationFn: () => api.createQuiz(lessonId, {
      title,
      questions: questions.map(q => ({
        text: q.text,
        choicesJson: JSON.stringify(q.choices.split(",").map(c => c.trim()).filter(Boolean)),
        correctIndex: q.correctIndex
      }))
    }),
    onSuccess: () => {
      setTitle(""); setQuestions([{ text: "", choices: "", correctIndex: 0 }]); setOpen(false);
      qc.invalidateQueries({ queryKey: ["course"] });
    }
  });

  if (!open) {
    return <button className="text-indigo-600 text-xs underline" onClick={() => setOpen(true)}>+ Add quiz</button>;
  }
  const setQ = (i: number, patch: Partial<QDraft>) =>
    setQuestions(qs => qs.map((q, j) => j === i ? { ...q, ...patch } : q));
  return (
    <div className="border rounded p-3 space-y-2">
      <input className="border rounded px-3 py-2 w-full text-sm" placeholder="Quiz title"
        value={title} onChange={e => setTitle(e.target.value)} />
      {questions.map((q, i) => (
        <div key={i} className="grid grid-cols-12 gap-2">
          <input className="border rounded px-2 py-1 text-sm col-span-5" placeholder="Question"
            value={q.text} onChange={e => setQ(i, { text: e.target.value })} />
          <input className="border rounded px-2 py-1 text-sm col-span-5" placeholder="Choices (comma-separated)"
            value={q.choices} onChange={e => setQ(i, { choices: e.target.value })} />
          <input className="border rounded px-2 py-1 text-sm col-span-2" type="number" min={0}
            title="Index of the correct choice (0-based)"
            value={q.correctIndex} onChange={e => setQ(i, { correctIndex: Number(e.target.value) })} />
        </div>
      ))}
      <div className="flex gap-2">
        <button className="text-indigo-600 text-xs underline"
          onClick={() => setQuestions(qs => [...qs, { text: "", choices: "", correctIndex: 0 }])}>
          + question
        </button>
        <div className="flex-1" />
        <button className="text-slate-500 text-xs" onClick={() => setOpen(false)}>Cancel</button>
        <button className="bg-indigo-600 text-white rounded px-3 py-1 text-xs disabled:opacity-50"
          disabled={!title || create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? "…" : "Save quiz"}
        </button>
      </div>
      {create.isError && <p className="text-red-600 text-xs">{String(create.error)}</p>}
    </div>
  );
}
