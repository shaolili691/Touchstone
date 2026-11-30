public class PasswordPolicy
{
  public static class ConfigNames
  {
    public const string Complexity = "Password Complexity";
    public const string Length = "Password Length";
    public const string Cycle = "Password Cycle";
    public const string Verify = "Password Verify";
    public const string Retry = "Password Retry";
  }

  public string Complexity { get; set; } = "weak";   // weak | strong
  public int MinLength { get; set; } = 6;
  public int CycleDays { get; set; } = 90;
  public bool PreventReuse { get; set; } = false;     // Password Verify = yes
  public int MaxRetry { get; set; } = 3;
}
