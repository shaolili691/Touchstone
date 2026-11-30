using System.Diagnostics;
using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Caching.Memory;

/// <summary>
/// Global baseline audit instrumentation: automatically logs Create/Update/Delete
/// (POST/PUT/PATCH/DELETE) and single-entity View (GET with a route {id}) for every
/// controller, so individual modules don't need to call the Audit API by hand to get
/// basic coverage. Login/Logout and approval actions are logged with richer, hand-written
/// calls elsewhere (AuthController, workflow controllers) since they need domain
/// knowledge (failure reasons, comments, steps) this filter can't infer from the route.
/// Deliberately defensive: any failure here is swallowed so it can never break the
/// real request it's observing.
/// </summary>
public class AuditLogActionFilter : IAsyncActionFilter
{
  // Handled with richer, purpose-built calls elsewhere, or excluded because they're
  // high-frequency/low-value (e.g. menu tree lookups fired on every page load) — skip
  // to avoid duplicate/noisy entries.
  private static readonly HashSet<string> ExcludedControllers = new(StringComparer.OrdinalIgnoreCase)
  {
    "Auth",
    "AuditLog",
    "Me",
    "Users", // 用户管理在控制器里写了更具体的审计记录
  };

  // A burst of duplicate calls to the same endpoint (double-fetch on page load, a
  // reference field re-resolving the same id, retried requests, etc.) should surface
  // as one audit entry, not one per HTTP call. Short in-memory window is enough since
  // this is about collapsing near-simultaneous duplicates, not deduping genuinely
  // separate visits.
  private static readonly TimeSpan DedupWindow = TimeSpan.FromSeconds(5);

  private readonly IAuditLogService _auditLogService;
  private readonly IMemoryCache _dedupCache;
  private readonly ILogger<AuditLogActionFilter> _logger;

  public AuditLogActionFilter(IAuditLogService auditLogService, IMemoryCache dedupCache, ILogger<AuditLogActionFilter> logger)
  {
    _auditLogService = auditLogService;
    _dedupCache = dedupCache;
    _logger = logger;
  }

  public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
  {
    var controllerName = context.Controller.GetType().Name;
    if (controllerName.EndsWith("Controller"))
    {
      controllerName = controllerName.Substring(0, controllerName.Length - "Controller".Length);
    }

    var httpMethod = context.HttpContext.Request.Method;
    var routeId = context.ActionArguments.TryGetValue("id", out var idVal) ? idVal?.ToString() : null;

    var shouldSkip = ExcludedControllers.Contains(controllerName)
      || (HttpMethods.IsGet(httpMethod) && routeId == null)
      || context.HttpContext.User.IsSuperAdmin();

    if (shouldSkip)
    {
      await next();
      return;
    }

    var actionName = context.ActionDescriptor.RouteValues.TryGetValue("action", out var a) ? a : null;
    var operation = InferOperation(httpMethod, actionName, context.HttpContext.Request.Path);

    var stopwatch = Stopwatch.StartNew();
    var executed = await next();
    stopwatch.Stop();

    if (operation == null) return;

    var userKey = context.HttpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value
      ?? context.HttpContext.Connection.RemoteIpAddress?.ToString()
      ?? "anonymous";
    var dedupKey = $"AuditLogDedup:{userKey}:{operation}:{controllerName}:{routeId}:{context.HttpContext.Request.Path}";

    if (_dedupCache.TryGetValue(dedupKey, out _))
    {
      return;
    }
    _dedupCache.Set(dedupKey, true, DedupWindow);

    try
    {
      var statusCode = context.HttpContext.Response.StatusCode;
      var success = statusCode < 400;

      var requestBody = context.ActionArguments.Count > 0
        ? context.ActionArguments
            .Where(kv => kv.Value != null
              && kv.Value is not CancellationToken
              && kv.Value is not IFormFile
              && kv.Value is not IFormFileCollection)
            .ToDictionary(kv => kv.Key, kv => kv.Value)
        : null;

      await _auditLogService.LogAsync(new AuditLogEntry
      {
        Operation = operation,
        Module = controllerName,
        EntityId = routeId,
        Description = $"{httpMethod} {context.HttpContext.Request.Path}",
        Result = success ? "Success" : "Fail",
        Severity = success ? "Info" : "Warning",
        RequestBody = requestBody,
        ResponseCode = statusCode,
        DurationMs = (int)stopwatch.ElapsedMilliseconds,
        ErrorMessage = executed.Exception?.Message,
      });
    }
    catch (Exception ex)
    {
      _logger.LogWarning(ex, "Audit auto-instrumentation failed for {Method} {Path}", httpMethod, context.HttpContext.Request.Path);
    }
  }

  private static string? InferOperation(string httpMethod, string? actionName, PathString path)
  {
    var lowerAction = (actionName ?? "").ToLowerInvariant();
    var lowerPath = path.Value?.ToLowerInvariant() ?? "";

    if (lowerAction.Contains("approve")) return "Approve";
    if (lowerAction.Contains("reject")) return "Reject";
    if (lowerAction.Contains("submit")) return "Submit";
    if (lowerAction.Contains("recall") || lowerAction.Contains("withdraw")) return "Recall";
    if (lowerAction.Contains("export") || lowerPath.Contains("export")) return "Export";
    if (lowerAction.Contains("import") || lowerPath.Contains("import")) return "Import";
    if (lowerAction.Contains("upload") || lowerPath.Contains("upload")) return "Upload";
    if (lowerAction.Contains("download") || lowerPath.Contains("download")) return "Download";

    if (HttpMethods.IsPost(httpMethod)) return "Create";
    if (HttpMethods.IsPut(httpMethod) || HttpMethods.IsPatch(httpMethod)) return "Update";
    if (HttpMethods.IsDelete(httpMethod)) return "Delete";
    if (HttpMethods.IsGet(httpMethod)) return "View";

    return null;
  }
}
