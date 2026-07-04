namespace Lms.Contracts;

// Published by Lms.Api when a student enrolls; consumed by the Worker -> notification.
public record EnrollmentSubmitted(Guid CourseId, string StudentId, DateTime EnrolledAt);

// Published by Lms.Api after a lesson's content blob is uploaded; Worker processes it.
public record ContentUploaded(Guid LessonId, string BlobUri);

// Published by the Worker once the blob is processed; consumed by Lms.Api to mark the lesson Ready.
public record LessonContentProcessed(Guid LessonId);
