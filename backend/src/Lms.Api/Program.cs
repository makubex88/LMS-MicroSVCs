using System.Security.Claims;
using System.Text;
using Azure.Storage.Blobs;
using Lms.Api.Data;
using Lms.Api.Models;
using Lms.Contracts;
using MassTransit;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;
var jwt = cfg.GetSection("Jwt");

builder.Services.AddDbContext<LmsDbContext>(o => o.UseSqlite("Data Source=/data/lms.db"));

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o => o.TokenValidationParameters = new()
    {
        ValidateIssuer = true, ValidateAudience = true, ValidateIssuerSigningKey = true,
        ValidIssuer = jwt["Issuer"], ValidAudience = jwt["Audience"],
        RoleClaimType = ClaimTypes.Role,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt["Key"]!))
    });
builder.Services.AddAuthorizationBuilder()
    // Admins can do anything an Instructor can; Admin-only actions use the "Admin" policy.
    .AddPolicy("Instructor", p => p.RequireRole("Instructor", "Admin"))
    .AddPolicy("Admin", p => p.RequireRole("Admin"));

builder.Services.AddSingleton(_ => new BlobServiceClient(cfg["AZURE_STORAGE_CONNECTION_STRING"]));

builder.Services.AddMassTransit(x =>
{
    // Lms.Api both publishes (enroll, content-uploaded) and consumes (lesson-ready).
    x.AddConsumer<Lms.Api.Consumers.LessonReadyConsumer>();
    x.UsingRabbitMq((ctx, c) =>
    {
        c.Host(cfg["RABBITMQ:HOST"] ?? "rabbitmq", h =>
        {
            h.Username(cfg["RABBITMQ:USER"] ?? "guest");
            h.Password(cfg["RABBITMQ:PASS"] ?? "guest");
        });
        c.ConfigureEndpoints(ctx);
    });
});

var app = builder.Build();
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<LmsDbContext>();
    await db.Database.EnsureCreatedAsync();
    await SeedAsync(db);
}

app.UseAuthentication();
app.UseAuthorization();

string Uid(HttpContext h) => h.User.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)
                             ?? h.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

// ---- Courses (read: any authed user; create: Instructor only) ----
app.MapGet("/courses", (LmsDbContext db) => db.Courses.Include(c => c.Lessons).ToList())
   .RequireAuthorization();

app.MapGet("/courses/{id:guid}", async (Guid id, LmsDbContext db) =>
    await db.Courses.Include(c => c.Lessons).ThenInclude(l => l.Quizzes).ThenInclude(q => q.Questions)
        .FirstOrDefaultAsync(c => c.Id == id) is { } c ? Results.Ok(c) : Results.NotFound())
   .RequireAuthorization();

app.MapPost("/courses", async (Course dto, HttpContext http, LmsDbContext db) =>
{
    dto.InstructorId = Uid(http);
    db.Courses.Add(dto);
    await db.SaveChangesAsync();
    return Results.Created($"/courses/{dto.Id}", dto);
}).RequireAuthorization("Instructor");

// ---- Lessons (Instructor) ----
app.MapPost("/courses/{courseId:guid}/lessons", async (Guid courseId, Lesson dto, LmsDbContext db) =>
{
    dto.CourseId = courseId;
    db.Lessons.Add(dto);
    await db.SaveChangesAsync();
    return Results.Created($"/lessons/{dto.Id}", dto);
}).RequireAuthorization("Instructor");

// ---- Content upload -> Azurite blob, then publish ContentUploaded (Instructor) ----
app.MapPost("/lessons/{lessonId:guid}/content", async (
    Guid lessonId, IFormFile file, LmsDbContext db,
    BlobServiceClient blobs, IPublishEndpoint bus) =>
{
    var lesson = await db.Lessons.FindAsync(lessonId);
    if (lesson is null) return Results.NotFound();

    var container = blobs.GetBlobContainerClient("lesson-content");
    await container.CreateIfNotExistsAsync();
    var blob = container.GetBlobClient($"{lessonId}/{file.FileName}");
    await using (var s = file.OpenReadStream()) await blob.UploadAsync(s, overwrite: true);

    lesson.ContentBlobUri = blob.Uri.ToString();
    await db.SaveChangesAsync();
    await bus.Publish(new ContentUploaded(lessonId, blob.Uri.ToString()));
    return Results.Ok(new { lesson.ContentBlobUri });
}).RequireAuthorization("Instructor").DisableAntiforgery();

// ---- Enroll -> publish EnrollmentSubmitted (any authed user) ----
app.MapPost("/courses/{courseId:guid}/enroll", async (
    Guid courseId, HttpContext http, LmsDbContext db, IPublishEndpoint bus) =>
{
    var studentId = Uid(http);
    var enr = new Enrollment { CourseId = courseId, StudentId = studentId };
    db.Enrollments.Add(enr);
    await db.SaveChangesAsync();
    await bus.Publish(new EnrollmentSubmitted(courseId, studentId, enr.EnrolledAt));
    return Results.Ok(enr);
}).RequireAuthorization();

// ---- Quiz create (Instructor) ----
app.MapPost("/lessons/{lessonId:guid}/quizzes", async (Guid lessonId, Quiz dto, LmsDbContext db) =>
{
    dto.LessonId = lessonId;
    db.Quizzes.Add(dto);
    await db.SaveChangesAsync();
    return Results.Created($"/quizzes/{dto.Id}", dto);
}).RequireAuthorization("Instructor");

// ---- Quiz attempt: grade answers[] against CorrectIndex ----
app.MapPost("/quizzes/{quizId:guid}/attempt", async (Guid quizId, int[] answers, LmsDbContext db) =>
{
    var qs = await db.Questions.Where(q => q.QuizId == quizId).OrderBy(q => q.Id).ToListAsync();
    var correct = qs.Where((q, i) => i < answers.Length && answers[i] == q.CorrectIndex).Count();
    return Results.Ok(new { total = qs.Count, correct, score = qs.Count == 0 ? 0 : correct * 100 / qs.Count });
}).RequireAuthorization();

// ---- Admin-only: see every enrollment across the platform ----
app.MapGet("/admin/enrollments", (LmsDbContext db) => db.Enrollments.ToList())
   .RequireAuthorization("Admin");

// ---- Admin-only: delete a course (cascades to lessons/quizzes) ----
app.MapDelete("/admin/courses/{id:guid}", async (Guid id, LmsDbContext db) =>
{
    var course = await db.Courses.Include(c => c.Lessons).ThenInclude(l => l.Quizzes)
        .FirstOrDefaultAsync(c => c.Id == id);
    if (course is null) return Results.NotFound();
    db.Courses.Remove(course);
    await db.SaveChangesAsync();
    return Results.NoContent();
}).RequireAuthorization("Admin");

app.Run();

// Seed one sample course -> lesson -> quiz -> 2 questions, so the SPA has data on first run.
static async Task SeedAsync(LmsDbContext db)
{
    if (await db.Courses.AnyAsync()) return;

    var course = new Course { Title = "Intro to Reinforcement Learning", Description = "Agents, rewards, Q-learning.", Published = true };
    var lesson = new Lesson { CourseId = course.Id, Title = "What is an MDP?", Order = 1, Status = "Ready" };
    var quiz = new Quiz { LessonId = lesson.Id, Title = "MDP basics" };
    quiz.Questions.Add(new Question { QuizId = quiz.Id, Text = "RL agents optimize for…", ChoicesJson = "[\"Loss\",\"Cumulative reward\",\"Accuracy\"]", CorrectIndex = 1 });
    quiz.Questions.Add(new Question { QuizId = quiz.Id, Text = "The 'M' in MDP stands for…", ChoicesJson = "[\"Markov\",\"Maximum\",\"Model\"]", CorrectIndex = 0 });
    lesson.Quizzes.Add(quiz);
    course.Lessons.Add(lesson);

    db.Courses.Add(course);
    await db.SaveChangesAsync();
}
