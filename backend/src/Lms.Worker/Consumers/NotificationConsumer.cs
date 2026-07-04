using Azure.Storage.Queues;
using Lms.Contracts;
using MassTransit;

namespace Lms.Worker.Consumers;

// EnrollmentSubmitted -> write a "welcome" notification to an Azurite queue (stands in for email).
public class NotificationConsumer(IConfiguration cfg, ILogger<NotificationConsumer> log)
    : IConsumer<EnrollmentSubmitted>
{
    public async Task Consume(ConsumeContext<EnrollmentSubmitted> ctx)
    {
        var msg = ctx.Message;
        log.LogInformation("Enrollment: student {Student} -> course {Course}", msg.StudentId, msg.CourseId);

        var queue = new QueueClient(cfg["AZURE_STORAGE_CONNECTION_STRING"], "notifications");
        await queue.CreateIfNotExistsAsync();
        await queue.SendMessageAsync(
            $"Welcome! Enrolled student {msg.StudentId} in course {msg.CourseId} at {msg.EnrolledAt:o}");
    }
}
