using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
namespace Identity.Api;
public class AuthDbContext(DbContextOptions<AuthDbContext> o) : IdentityDbContext<AppUser>(o) { }
