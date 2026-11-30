/// <summary>
/// Input model passed to IAuditLogService.LogAsync. Category/UserId/UserName/IPAddress/
/// UserAgent/RequestMethod/RequestUrl/TraceId are auto-filled from the ambient HTTP
/// context by the service when left null, so callers only need to set what they know.
/// </summary>
public class AuditLogEntry
{
  public string Operation { get; set; } = "";
  public string? Category { get; set; }
  public string Module { get; set; } = "";
  public string? Page { get; set; }
  public string? EntityName { get; set; }
  public string? EntityId { get; set; }
  public string? Description { get; set; }
  public string Result { get; set; } = "Success";
  public string Severity { get; set; } = "Info";

  public int? UserId { get; set; }
  public string? UserName { get; set; }
  public string? FullName { get; set; }
  public string? RoleName { get; set; }
  public string? Department { get; set; }

  public object? OldData { get; set; }
  public object? NewData { get; set; }
  public object? SearchCondition { get; set; }
  public object? RequestBody { get; set; }

  public int? ResponseCode { get; set; }
  public int? DurationMs { get; set; }

  public string? ErrorMessage { get; set; }
  public string? Exception { get; set; }
  public string? StackTrace { get; set; }
}
