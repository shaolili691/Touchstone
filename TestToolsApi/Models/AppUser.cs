/// <summary>用户账号（design.md §5.1.8）。权限不挂在用户上，而是通过 UserGroupMember 属于各级用户组。</summary>
public class AppUser
{
  public int Id { get; set; }
  /// <summary>登录名，系统内唯一。</summary>
  public string Username { get; set; } = "";
  /// <summary>姓名（显示用）。</summary>
  public string? Name { get; set; }
  public string? Email { get; set; }
  public string? Phone { get; set; }
  public string PasswordHash { get; set; } = "";
  public bool IsActive { get; set; } = true;

  public DateTime PasswordChangedAt { get; set; } = DateTime.UtcNow;
  public int FailedLoginAttempts { get; set; } = 0;
  public bool IsLocked { get; set; } = false;
  public bool MustChangePassword { get; set; } = false;
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
