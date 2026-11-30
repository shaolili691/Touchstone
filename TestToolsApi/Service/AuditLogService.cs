using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;

public class AuditLogService : IAuditLogService
{
  private readonly AuditLogChannel _channel;
  private readonly IHttpContextAccessor _httpContextAccessor;
  private readonly AppDbContext _db;
  private readonly ILogger<AuditLogService> _logger;

  public AuditLogService(AuditLogChannel channel, IHttpContextAccessor httpContextAccessor, AppDbContext db, ILogger<AuditLogService> logger)
  {
    _channel = channel;
    _httpContextAccessor = httpContextAccessor;
    _db = db;
    _logger = logger;
  }

  public Task LogAsync(AuditLogEntry entry)
  {
    // Audit logging is a side-channel: a bug here (bad serialization, missing
    // context, etc.) must never fail the real business operation that called us.
    try
    {
      LogCore(entry);
    }
    catch (Exception ex)
    {
      _logger.LogWarning(ex, "Failed to build audit log entry (Operation={Operation}, Module={Module})", entry.Operation, entry.Module);
    }
    return Task.CompletedTask;
  }

  private void LogCore(AuditLogEntry entry)
  {
    var httpContext = _httpContextAccessor.HttpContext;
    var user = httpContext?.User;

    // Single choke point for every audit write, no matter which controller/service
    // triggered it (generic auto-instrumentation, or hand-written calls like
    // UserService's Create/Update/Delete/Unlock) — the super admin must never be
    // audit-logged, and this is the one place that always has the caller's claims.
    if (user?.IsSuperAdmin() == true) return;

    var userId = entry.UserId ?? TryGetClaimInt(user, ClaimTypes.NameIdentifier);
    var userName = entry.UserName ?? user?.Identity?.Name;
    var userAgent = httpContext?.Request?.Headers.UserAgent.ToString();
    var (browser, browserVersion, os, device) = AuditLogHelpers.ParseUserAgent(userAgent);
    var traceId = httpContext?.TraceIdentifier;

    var oldDataJson = AuditLogHelpers.SerializeMasked(entry.OldData);
    var newDataJson = AuditLogHelpers.SerializeMasked(entry.NewData);

    var log = new SystemAuditLog
    {
      LogTime = DateTime.UtcNow,
      Operation = entry.Operation,
      Category = entry.Category ?? AuditLogHelpers.InferCategory(entry.Operation),
      Module = entry.Module,
      Page = entry.Page,
      EntityName = entry.EntityName,
      EntityId = entry.EntityId,
      Description = entry.Description,
      Result = entry.Result,
      Severity = entry.Severity,

      UserId = userId,
      UserName = userName,
      FullName = entry.FullName,
      RoleName = entry.RoleName,
      Department = entry.Department,

      TraceId = traceId,
      RequestId = traceId,

      IPAddress = httpContext?.Connection?.RemoteIpAddress?.ToString(),
      Browser = browser,
      BrowserVersion = browserVersion,
      OperatingSystem = os,
      Device = device,
      UserAgent = AuditLogHelpers.Truncate(userAgent, 1000),

      RequestMethod = httpContext?.Request?.Method,
      RequestUrl = httpContext == null ? null : AuditLogHelpers.Truncate($"{httpContext.Request.Path}{httpContext.Request.QueryString}", 2000),
      RequestBody = AuditLogHelpers.SerializeMasked(entry.RequestBody),
      ResponseCode = entry.ResponseCode,
      DurationMs = entry.DurationMs,

      OldData = oldDataJson,
      NewData = newDataJson,
      ChangedFields = AuditLogHelpers.ComputeChangedFields(oldDataJson, newDataJson),
      SearchCondition = AuditLogHelpers.SerializeMasked(entry.SearchCondition),

      ErrorMessage = entry.ErrorMessage,
      Exception = entry.Exception,
      StackTrace = AuditLogHelpers.Truncate(entry.StackTrace, 8000),

      CreatedAt = DateTime.UtcNow,
    };

    _channel.Enqueue(log);
  }

  private static int? TryGetClaimInt(ClaimsPrincipal? user, string claimType)
  {
    var value = user?.Claims.FirstOrDefault(c => c.Type == claimType)?.Value;
    return int.TryParse(value, out var id) ? id : null;
  }

  public Task LogLoginAsync(string userName, int? userId, bool success, string? failReason, long durationMs)
  {
    return LogAsync(new AuditLogEntry
    {
      Operation = success ? "Login" : "LoginFailed",
      Module = "Auth",
      UserId = userId,
      UserName = userName,
      Result = success ? "Success" : "Fail",
      Severity = success ? "Info" : "Warning",
      Description = success ? "User logged in" : $"Login failed: {failReason}",
      ErrorMessage = success ? null : failReason,
      DurationMs = (int)durationMs,
    });
  }

  public Task LogLogoutAsync(int? userId, string? userName)
  {
    return LogAsync(new AuditLogEntry
    {
      Operation = "Logout",
      Module = "Auth",
      UserId = userId,
      UserName = userName,
      Description = "User logged out",
    });
  }

  public Task LogCrudAsync(string operation, string module, string? entityName, string? entityId, object? oldData, object? newData, string? description = null)
  {
    return LogAsync(new AuditLogEntry
    {
      Operation = operation,
      Module = module,
      EntityName = entityName,
      EntityId = entityId,
      OldData = oldData,
      NewData = newData,
      Description = description,
    });
  }

  public Task LogApprovalAsync(string operation, string module, string? entityName, string? entityId, string? comment, string? step, string? description = null)
  {
    return LogAsync(new AuditLogEntry
    {
      Operation = operation,
      Module = module,
      EntityName = entityName,
      EntityId = entityId,
      Description = description ?? $"{operation} at step '{step}'{(string.IsNullOrWhiteSpace(comment) ? "" : $": {comment}")}",
    });
  }

  public Task LogFileAsync(string operation, string module, string fileName, long? sizeBytes, string? version = null)
  {
    return LogAsync(new AuditLogEntry
    {
      Operation = operation,
      Module = module,
      EntityName = fileName,
      Description = $"{operation} '{fileName}'" + (sizeBytes.HasValue ? $" ({sizeBytes.Value} bytes)" : "") + (string.IsNullOrWhiteSpace(version) ? "" : $", version {version}"),
    });
  }

  public async Task<(List<AuditLogDto> items, int totalCount)> QueryAsync(int skip, int take, Dictionary<string, string>? filters)
  {
    var query = _db.SystemAuditLogs.AsQueryable();

    if (filters != null)
    {
      if (filters.TryGetValue("operation", out var operation) && !string.IsNullOrWhiteSpace(operation))
        query = query.Where(l => l.Operation == operation);

      if (filters.TryGetValue("category", out var category) && !string.IsNullOrWhiteSpace(category))
        query = query.Where(l => l.Category == category);

      if (filters.TryGetValue("module", out var module) && !string.IsNullOrWhiteSpace(module))
        query = query.Where(l => l.Module == module);

      if (filters.TryGetValue("userId", out var userIdStr) && int.TryParse(userIdStr, out var userId))
        query = query.Where(l => l.UserId == userId);

      if (filters.TryGetValue("userName", out var userName) && !string.IsNullOrWhiteSpace(userName))
        query = query.Where(l => l.UserName != null && l.UserName.Contains(userName));

      if (filters.TryGetValue("entityName", out var entityName) && !string.IsNullOrWhiteSpace(entityName))
        query = query.Where(l => l.EntityName == entityName);

      if (filters.TryGetValue("entityId", out var entityId) && !string.IsNullOrWhiteSpace(entityId))
        query = query.Where(l => l.EntityId == entityId);

      if (filters.TryGetValue("result", out var result) && !string.IsNullOrWhiteSpace(result))
        query = query.Where(l => l.Result == result);

      if (filters.TryGetValue("severity", out var severity) && !string.IsNullOrWhiteSpace(severity))
        query = query.Where(l => l.Severity == severity);

      if (filters.TryGetValue("keyword", out var keyword) && !string.IsNullOrWhiteSpace(keyword))
        query = query.Where(l => (l.Description != null && l.Description.Contains(keyword)) || l.Module.Contains(keyword));

      if (filters.TryGetValue("dateFrom", out var dateFromStr) && DateTime.TryParse(dateFromStr, out var dateFrom))
        query = query.Where(l => l.LogTime >= dateFrom);

      if (filters.TryGetValue("dateTo", out var dateToStr) && DateTime.TryParse(dateToStr, out var dateTo))
        query = query.Where(l => l.LogTime <= dateTo);
    }

    var totalCount = await query.CountAsync();

    var items = await query
      .OrderByDescending(l => l.LogTime)
      .Skip(skip)
      .Take(take)
      .Select(l => new AuditLogDto
      {
        Id = l.Id,
        LogTime = l.LogTime,
        Operation = l.Operation,
        Category = l.Category,
        Module = l.Module,
        Page = l.Page,
        EntityName = l.EntityName,
        EntityId = l.EntityId,
        Description = l.Description,
        Result = l.Result,
        Severity = l.Severity,
        UserId = l.UserId,
        UserName = l.UserName,
        FullName = l.FullName,
        RoleName = l.RoleName,
        Department = l.Department,
        IPAddress = l.IPAddress,
        Browser = l.Browser,
        BrowserVersion = l.BrowserVersion,
        OperatingSystem = l.OperatingSystem,
        Device = l.Device,
        RequestMethod = l.RequestMethod,
        RequestUrl = l.RequestUrl,
        ResponseCode = l.ResponseCode,
        DurationMs = l.DurationMs,
        ChangedFields = l.ChangedFields,
        ErrorMessage = l.ErrorMessage,
      })
      .ToListAsync();

    return (items, totalCount);
  }

  public async Task<AuditLogDto?> GetByIdAsync(long id)
  {
    var l = await _db.SystemAuditLogs.FirstOrDefaultAsync(x => x.Id == id);
    if (l == null) return null;

    return new AuditLogDto
    {
      Id = l.Id,
      LogTime = l.LogTime,
      Operation = l.Operation,
      Category = l.Category,
      Module = l.Module,
      Page = l.Page,
      EntityName = l.EntityName,
      EntityId = l.EntityId,
      Description = l.Description,
      Result = l.Result,
      Severity = l.Severity,
      UserId = l.UserId,
      UserName = l.UserName,
      FullName = l.FullName,
      RoleName = l.RoleName,
      Department = l.Department,
      SessionId = l.SessionId,
      TraceId = l.TraceId,
      CorrelationId = l.CorrelationId,
      RequestId = l.RequestId,
      IPAddress = l.IPAddress,
      Country = l.Country,
      City = l.City,
      Browser = l.Browser,
      BrowserVersion = l.BrowserVersion,
      OperatingSystem = l.OperatingSystem,
      Device = l.Device,
      UserAgent = l.UserAgent,
      RequestMethod = l.RequestMethod,
      RequestUrl = l.RequestUrl,
      RequestBody = l.RequestBody,
      ResponseCode = l.ResponseCode,
      DurationMs = l.DurationMs,
      OldData = l.OldData,
      NewData = l.NewData,
      ChangedFields = l.ChangedFields,
      SearchCondition = l.SearchCondition,
      ErrorMessage = l.ErrorMessage,
      Exception = l.Exception,
      StackTrace = l.StackTrace,
    };
  }
}
