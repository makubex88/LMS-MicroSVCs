using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Identity.Api;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var jwt = builder.Configuration.GetSection("Jwt");

builder.Services.AddDbContext<AuthDbContext>(o => o.UseSqlite("Data Source=/data/identity.db"));
builder.Services.AddIdentityCore<AppUser>(o =>
    {
        o.Password.RequiredLength = 6;
        o.User.RequireUniqueEmail = true;
    })
    .AddRoles<IdentityRole>()
    .AddEntityFrameworkStores<AuthDbContext>();

var app = builder.Build();

// Create DB + seed roles and demo users on boot (fine for a spike).
using (var scope = app.Services.CreateScope())
{
    var sp = scope.ServiceProvider;
    await sp.GetRequiredService<AuthDbContext>().Database.EnsureCreatedAsync();
    await SeedAsync(sp);
}

app.MapPost("/register", async (RegisterDto dto, UserManager<AppUser> users) =>
{
    var user = new AppUser { UserName = dto.Email, Email = dto.Email };
    var result = await users.CreateAsync(user, dto.Password);
    if (!result.Succeeded) return Results.BadRequest(result.Errors);
    await users.AddToRoleAsync(user, "Student");   // new signups are Students
    return Results.Ok();
});

app.MapPost("/login", async (LoginDto dto, UserManager<AppUser> users) =>
{
    var user = await users.FindByEmailAsync(dto.Email);
    if (user is null || !await users.CheckPasswordAsync(user, dto.Password))
        return Results.Unauthorized();

    var roles = await users.GetRolesAsync(user);
    var claims = new List<Claim>
    {
        new(JwtRegisteredClaimNames.Sub, user.Id),
        new(JwtRegisteredClaimNames.Email, user.Email!)
    };
    claims.AddRange(roles.Select(r => new Claim(ClaimTypes.Role, r)));

    var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt["Key"]!));
    var token = new JwtSecurityToken(
        issuer: jwt["Issuer"], audience: jwt["Audience"], claims: claims,
        expires: DateTime.UtcNow.AddHours(8),
        signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
    return Results.Ok(new
    {
        token = new JwtSecurityTokenHandler().WriteToken(token),
        email = user.Email,
        roles
    });
});

app.Run();

static async Task SeedAsync(IServiceProvider sp)
{
    var roleMgr = sp.GetRequiredService<RoleManager<IdentityRole>>();
    var userMgr = sp.GetRequiredService<UserManager<AppUser>>();

    foreach (var r in new[] { "Admin", "Instructor", "Student" })
        if (!await roleMgr.RoleExistsAsync(r))
            await roleMgr.CreateAsync(new IdentityRole(r));

    async Task Ensure(string email, string role)
    {
        if (await userMgr.FindByEmailAsync(email) is not null) return;
        var u = new AppUser { UserName = email, Email = email, EmailConfirmed = true };
        await userMgr.CreateAsync(u, "Passw0rd!");
        await userMgr.AddToRoleAsync(u, role);
    }
    // One seeded user per role (all password Passw0rd!).
    await Ensure("admin@lms.dev", "Admin");
    await Ensure("instructor@lms.dev", "Instructor");
    await Ensure("student@lms.dev", "Student");
}

record RegisterDto(string Email, string Password);
record LoginDto(string Email, string Password);
