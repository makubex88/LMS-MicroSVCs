// Thin fetch wrapper. In dev, Vite proxies /api -> gateway :8080.
const BASE = "/api";
let token: string | null = null;
let roles: string[] = [];
export const setToken = (t: string) => { token = t; };
export const setRoles = (r: string[]) => { roles = r; };
export const hasRole = (r: string) => roles.includes(r);
export const clearAuth = () => { token = null; roles = []; };

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {})
    }
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.status === 204 ? (undefined as T) : res.json();
}

// Multipart upload — must NOT set Content-Type (browser sets the boundary).
async function upload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(BASE + path, {
    method: "POST",
    body: form,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

export const api = {
  login: (email: string, password: string) =>
    req<LoginResult>("/identity/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  register: (email: string, password: string) =>
    req<void>("/identity/register", { method: "POST", body: JSON.stringify({ email, password }) }),
  courses: () => req<Course[]>("/lms/courses"),
  course: (id: string) => req<Course>(`/lms/courses/${id}`),
  enroll: (id: string) => req<unknown>(`/lms/courses/${id}/enroll`, { method: "POST" }),
  attempt: (quizId: string, answers: number[]) =>
    req<AttemptResult>(`/lms/quizzes/${quizId}/attempt`, { method: "POST", body: JSON.stringify(answers) }),
  // Authoring (Instructor/Admin)
  createCourse: (body: { title: string; description: string }) =>
    req<Course>("/lms/courses", { method: "POST", body: JSON.stringify(body) }),
  createLesson: (courseId: string, body: { title: string; order: number }) =>
    req<Lesson>(`/lms/courses/${courseId}/lessons`, { method: "POST", body: JSON.stringify(body) }),
  uploadContent: (lessonId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return upload<{ contentBlobUri: string }>(`/lms/lessons/${lessonId}/content`, fd);
  },
  createQuiz: (lessonId: string, body: NewQuiz) =>
    req<Quiz>(`/lms/lessons/${lessonId}/quizzes`, { method: "POST", body: JSON.stringify(body) }),
  // Admin-only
  deleteCourse: (id: string) => req<void>(`/lms/admin/courses/${id}`, { method: "DELETE" }),
  enrollments: () => req<Enrollment[]>("/lms/admin/enrollments")
};

export interface NewQuiz {
  title: string;
  questions: { text: string; choicesJson: string; correctIndex: number }[];
}
export interface Enrollment { id: string; courseId: string; studentId: string; enrolledAt: string; }
export interface LoginResult { token: string; email: string; roles: string[]; }
export interface AttemptResult { total: number; correct: number; score: number; }
export interface Question { id: string; text: string; choicesJson: string; }
export interface Quiz { id: string; title: string; questions: Question[]; }
export interface Lesson { id: string; title: string; order: number; status: string; contentBlobUri?: string; quizzes: Quiz[]; }
export interface Course { id: string; title: string; description: string; published: boolean; lessons: Lesson[]; }
