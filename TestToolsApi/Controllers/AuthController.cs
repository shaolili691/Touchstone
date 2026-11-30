// Controllers/AuthController.cs
using System.Security.Claims;
using System.Diagnostics;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IdentityModel.Tokens;
using System.Text;
using System.IdentityModel.Tokens.Jwt;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
  private readonly IConfiguration _config;
  private readonly AppDbContext _context;
  private readonly IPasswordPolicyService _passwordPolicy;
  private readonly IAuditLogService _auditLog;
  private readonly SuperAdminOptions _superAdmin;

  public AuthController(IConfiguration config, AppDbContext context, IPasswordPolicyService passwordPolicy, IAuditLogService auditLog, IOptions<SuperAdminOptions> superAdmin)
  {
    _config = config;
    _context = context;
    _passwordPolicy = passwordPolicy;
    _auditLog = auditLog;
    _superAdmin = superAdmin.Value;
  }

  [HttpPost("login")]
  public async Task<IActionResult> Login([FromBody] LoginRequest request)
  {
    var sw = Stopwatch.StartNew();

    // 0. 内置超级管理员：仅来自配置文件，不查询/写入 Users 表，不记录 Audit Log
    if (_superAdmin.Enabled && !string.IsNullOrEmpty(_superAdmin.Username)
      && string.Equals(request.Username, _superAdmin.Username, StringComparison.OrdinalIgnoreCase))
    {
      if (!string.IsNullOrEmpty(_superAdmin.PasswordHash) && BCrypt.Net.BCrypt.Verify(request.Password, _superAdmin.PasswordHash))
      {
        var superClaims = new List<Claim>
        {
          new Claim(ClaimTypes.Name, _superAdmin.Username),
          new Claim(ClaimTypes.NameIdentifier, "0"),
          new Claim(SuperAdminExtensions.ClaimType, "true"),
        };
        var superKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_config["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key is not configured")));
        var superCreds = new SigningCredentials(superKey, SecurityAlgorithms.HmacSha256);
        var superToken = new JwtSecurityToken(
          issuer: _config["Jwt:Issuer"] ?? "dev-issuer",
          audience: _config["Jwt:Audience"] ?? "dev-audience",
          claims: superClaims,
          expires: DateTime.Now.AddHours(2),
          signingCredentials: superCreds
        );

        return Ok(new LoginResponse
        {
          Token = new JwtSecurityTokenHandler().WriteToken(superToken),
          PasswordExpired = false,
          MustChangePassword = false
        });
      }

      return Unauthorized(new
      {
        message = "用户名或密码错误",
        errorCode = "INVALID_CREDENTIALS"
      });
    }

    // 1. 从数据库查用户
    var user = await _context.Users.FirstOrDefaultAsync(u => u.Username == request.Username);
    if (user == null)
    {
      await _auditLog.LogLoginAsync(request.Username, null, false, "User not found", sw.ElapsedMilliseconds);
      // return Unauthorized("用户名或密码错误");
      return Unauthorized(new
    {
        message = "用户名或密码错误",
        errorCode = "INVALID_CREDENTIALS"
    });
    }

    var policy = await _passwordPolicy.GetPolicyAsync();

    // 2. 账号是否已因多次密码错误被锁定
    if (user.IsLocked)
    {
      await _auditLog.LogLoginAsync(user.Username, user.Id, false, "Account locked", sw.ElapsedMilliseconds);
      return StatusCode(403, new
      {
        message = "账号已被锁定，请联系管理员解锁",
        errorCode = "ACCOUNT_LOCKED"
      });
    }

    // 3. 验证密码 (用 BCrypt 验证哈希)
    bool validPassword = BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash);
    if (!validPassword)
    {
      user.FailedLoginAttempts += 1;
      if (user.FailedLoginAttempts >= policy.MaxRetry)
      {
        user.IsLocked = true;
        await _context.SaveChangesAsync();
        await _auditLog.LogLoginAsync(user.Username, user.Id, false, "Invalid password (account now locked)", sw.ElapsedMilliseconds);
        return StatusCode(403, new
        {
          message = "密码错误次数过多，账号已被锁定，请联系管理员解锁",
          errorCode = "ACCOUNT_LOCKED"
        });
      }

      await _context.SaveChangesAsync();
      await _auditLog.LogLoginAsync(user.Username, user.Id, false, "Invalid password", sw.ElapsedMilliseconds);
      return Unauthorized(new
      {
        message = "用户名或密码错误",
        errorCode = "INVALID_CREDENTIALS"
      });
    }

    // 4. 检查用户状态
    if (!user.IsActive)
{
    await _auditLog.LogLoginAsync(user.Username, user.Id, false, "Account disabled", sw.ElapsedMilliseconds);
    return StatusCode(403, new
    {
        message = "该用户已被禁用，无法登录",
        errorCode = "USER_DISABLED"
    });
}

    // 5. 登录成功，重置失败计数；判断密码是否已超过有效期
    user.FailedLoginAttempts = 0;
    await _context.SaveChangesAsync();
    bool passwordExpired = (DateTime.UtcNow - user.PasswordChangedAt).TotalDays > policy.CycleDays;
    await _auditLog.LogLoginAsync(user.Username, user.Id, true, null, sw.ElapsedMilliseconds);

    // 6. 创建 Claims（可以根据需求加入角色、权限）
    var claims = new List<Claim>
    {
        new Claim(ClaimTypes.Name, user.Username),
        new Claim(ClaimTypes.NameIdentifier, user.Id.ToString())
    };
    var jwtKey = _config["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key is not configured");
    var jwtIssuer = _config["Jwt:Issuer"] ?? "dev-issuer";
    var jwtAudience = _config["Jwt:Audience"] ?? "dev-audience";
    // 7. 生成 JWT Token
    var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey));
    var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

    var token = new JwtSecurityToken(
        issuer: jwtIssuer,
        audience: jwtAudience,
        claims: claims,
        expires: DateTime.Now.AddHours(2),
        signingCredentials: creds
    );

    // 8. 返回 Token（passwordExpired 提示前端密码已超过有效期；mustChangePassword 为 true 时前端应强制跳转到修改密码页）
    return Ok(new LoginResponse
    {
      Token = new JwtSecurityTokenHandler().WriteToken(token),
      PasswordExpired = passwordExpired,
      MustChangePassword = user.MustChangePassword
    });

  }

  [Authorize]
  [HttpPost("change-password")]
  public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequest request)
  {
    if (User.IsSuperAdmin())
    {
      return StatusCode(403, new { message = "超级管理员密码不可通过接口修改，请更新服务器配置", errorCode = "SUPER_ADMIN_PASSWORD_LOCKED" });
    }

    var userIdClaim = User.Claims.FirstOrDefault(c => c.Type == ClaimTypes.NameIdentifier || c.Type == "sub");
    if (userIdClaim == null || !int.TryParse(userIdClaim.Value, out var userId))
    {
      return Unauthorized(new { message = "未找到用户ID", errorCode = "INVALID_CREDENTIALS" });
    }

    var user = await _context.Users.FirstOrDefaultAsync(u => u.Id == userId);
    if (user == null)
    {
      return Unauthorized(new { message = "用户不存在", errorCode = "INVALID_CREDENTIALS" });
    }

    if (!BCrypt.Net.BCrypt.Verify(request.CurrentPassword, user.PasswordHash))
    {
      return BadRequest(new { message = "当前密码不正确", errorCode = "INVALID_CURRENT_PASSWORD" });
    }

    try
    {
      await _passwordPolicy.ValidateNewPasswordAsync(request.NewPassword, user.PasswordHash);
    }
    catch (PasswordPolicyException ex)
    {
      return BadRequest(new { message = ex.Message, errorCode = "PASSWORD_POLICY_VIOLATION" });
    }

    user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.NewPassword);
    user.PasswordChangedAt = DateTime.UtcNow;
    user.MustChangePassword = false;
    await _context.SaveChangesAsync();

    return Ok();
  }

  [Authorize]
  [HttpPost("logout")]
  public async Task<IActionResult> Logout()
  {
    var userIdClaim = User.Claims.FirstOrDefault(c => c.Type == ClaimTypes.NameIdentifier || c.Type == "sub");
    int? userId = int.TryParse(userIdClaim?.Value, out var id) ? id : null;
    var userName = User.Identity?.Name;

    if (!User.IsSuperAdmin())
    {
      await _auditLog.LogLogoutAsync(userId, userName);
    }

    return Ok();
  }


  [HttpGet("current-user-id")]
  public IActionResult GetCurrentUserId()
  {
    var userIdClaim = User.Claims.FirstOrDefault(c => c.Type == ClaimTypes.NameIdentifier || c.Type == "sub");
    if (userIdClaim == null)
    {
      return Unauthorized("未找到用户ID");
    }
    return Ok(new { UserId = userIdClaim.Value });
  }
}
