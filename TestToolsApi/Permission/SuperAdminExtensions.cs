using System.Security.Claims;

public static class SuperAdminExtensions
{
  public const string ClaimType = "isSuperAdmin";

  public static bool IsSuperAdmin(this ClaimsPrincipal user) =>
    user.Claims.Any(c => c.Type == ClaimType && c.Value == "true");
}
