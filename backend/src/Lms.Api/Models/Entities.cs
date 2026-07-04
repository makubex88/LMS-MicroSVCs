namespace Lms.Api.Models;

public class Course
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Title { get; set; } = "";
    public string Description { get; set; } = "";
    public string InstructorId { get; set; } = "";
    public bool Published { get; set; }
    public List<Lesson> Lessons { get; set; } = new();
}

public class Lesson
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CourseId { get; set; }
    public string Title { get; set; } = "";
    public int Order { get; set; }
    public string? ContentBlobUri { get; set; }
    public string Status { get; set; } = "Draft";   // Draft | Ready
    public List<Quiz> Quizzes { get; set; } = new();
}

public class Quiz
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid LessonId { get; set; }
    public string Title { get; set; } = "";
    public List<Question> Questions { get; set; } = new();
}

public class Question
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid QuizId { get; set; }
    public string Text { get; set; } = "";
    public string ChoicesJson { get; set; } = "[]";  // JSON array of strings
    public int CorrectIndex { get; set; }
}

public class Enrollment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CourseId { get; set; }
    public string StudentId { get; set; } = "";
    public DateTime EnrolledAt { get; set; } = DateTime.UtcNow;
}
