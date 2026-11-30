public class PasswordPolicyService : IPasswordPolicyService
{
  private readonly ISystemConfRepository _repo;

  public PasswordPolicyService(ISystemConfRepository repo)
  {
    _repo = repo;
  }

  public async Task<PasswordPolicy> GetPolicyAsync()
  {
    var configs = await _repo.GetAllAsync();
    var map = configs.ToDictionary(c => c.Name, c => c.Value);
    var policy = new PasswordPolicy();

    if (map.TryGetValue(PasswordPolicy.ConfigNames.Complexity, out var complexity) && !string.IsNullOrWhiteSpace(complexity))
    {
      policy.Complexity = complexity.Trim().ToLowerInvariant();
    }

    if (map.TryGetValue(PasswordPolicy.ConfigNames.Length, out var lengthStr) && int.TryParse(lengthStr, out var length) && length > 0)
    {
      policy.MinLength = length;
    }

    if (map.TryGetValue(PasswordPolicy.ConfigNames.Cycle, out var cycleStr) && int.TryParse(cycleStr, out var cycle) && cycle > 0)
    {
      policy.CycleDays = cycle;
    }

    if (map.TryGetValue(PasswordPolicy.ConfigNames.Verify, out var verify) && !string.IsNullOrWhiteSpace(verify))
    {
      policy.PreventReuse = verify.Trim().Equals("yes", StringComparison.OrdinalIgnoreCase);
    }

    if (map.TryGetValue(PasswordPolicy.ConfigNames.Retry, out var retryStr) && int.TryParse(retryStr, out var retry) && retry > 0)
    {
      policy.MaxRetry = retry;
    }

    return policy;
  }

  public async Task ValidateNewPasswordAsync(string password, string? previousPasswordHash)
  {
    // Length/complexity are NOT checked here: the client SHA-256-hashes the real
    // password before it ever reaches this API (to match the existing login flow,
    // which verifies BCrypt(sha256(typed password)) against the stored hash), so
    // `password` here is always a 64-char hex digest, not the user's real input.
    // The client validates length/complexity against the real password (via
    // GET /api/systemConf) before hashing. Reuse detection still works correctly
    // here because the same real password always produces the same digest.
    var policy = await GetPolicyAsync();

    if (policy.PreventReuse && !string.IsNullOrEmpty(previousPasswordHash) && BCrypt.Net.BCrypt.Verify(password, previousPasswordHash))
    {
      throw new PasswordPolicyException("New password must be different from the previous password.");
    }
  }
}
