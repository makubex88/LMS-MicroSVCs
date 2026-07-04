using Lms.Api.Data;
using Lms.Contracts;
using MassTransit;
using Microsoft.EntityFrameworkCore;

namespace Lms.Api.Consumers;

// LessonContentProcessed (from the Worker) -> mark the lesson Ready in Lms.Api's own DB.
public class LessonReadyConsumer(LmsDbContext db, ILogger<LessonReadyConsumer> log)
    : IConsumer<LessonContentProcessed>
{
    public async Task Consume(ConsumeContext<LessonContentProcessed> ctx)
    {
        var lesson = await db.Lessons.FirstOrDefaultAsync(l => l.Id == ctx.Message.LessonId);
        if (lesson is null) return;
        lesson.Status = "Ready";
        await db.SaveChangesAsync();
        log.LogInformation("Lesson {Lesson} marked Ready", lesson.Id);
    }
}
