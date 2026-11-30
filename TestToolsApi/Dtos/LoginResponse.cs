public class LoginResponse
{
  public string Token { get; set; }
  public bool PasswordExpired { get; set; }
  public bool MustChangePassword { get; set; }
}