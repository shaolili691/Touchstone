public interface IPasswordPolicyService
{
  Task<PasswordPolicy> GetPolicyAsync();

  /// <summary>
  /// Validates a new password against the configured SystemConf policy.
  /// Throws PasswordPolicyException with a user-facing message when the policy is violated.
  /// </summary>
  /// <param name="password">The new plaintext password being set.</param>
  /// <param name="previousPasswordHash">The user's current BCrypt hash, used for the no-reuse check. Null on create.</param>
  Task ValidateNewPasswordAsync(string password, string? previousPasswordHash);
}
