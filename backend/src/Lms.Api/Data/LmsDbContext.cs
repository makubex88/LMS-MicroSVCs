using Lms.Api.Models;
using Microsoft.EntityFrameworkCore;
namespace Lms.Api.Data;

public class LmsDbContext(DbContextOptions<LmsDbContext> o) : DbContext(o)
{
    public DbSet<Course> Courses => Set<Course>();
    public DbSet<Lesson> Lessons => Set<Lesson>();
    public DbSet<Quiz> Quizzes => Set<Quiz>();
    public DbSet<Question> Questions => Set<Question>();
    public DbSet<Enrollment> Enrollments => Set<Enrollment>();
}
