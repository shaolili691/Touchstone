public class SystemAuditLog
{
  public long Id { get; set; }
  public DateTime LogTime { get; set; }
  public string Operation { get; set; } = "";
  public string Category { get; set; } = "";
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

  public string? SessionId { get; set; }
  public string? TraceId { get; set; }
  public string? CorrelationId { get; set; }
  public string? RequestId { get; set; }

  public string? IPAddress { get; set; }
  public string? Country { get; set; }
  public string? City { get; set; }
  public string? Browser { get; set; }
  public string? BrowserVersion { get; set; }
  public string? OperatingSystem { get; set; }
  public string? Device { get; set; }
  public string? UserAgent { get; set; }

  public string? RequestMethod { get; set; }
  public string? RequestUrl { get; set; }
  public string? RequestBody { get; set; }
  public int? ResponseCode { get; set; }
  public int? DurationMs { get; set; }

  public string? OldData { get; set; }
  public string? NewData { get; set; }
  public string? ChangedFields { get; set; }
  public string? SearchCondition { get; set; }

  public string? ErrorMessage { get; set; }
  public string? Exception { get; set; }
  public string? StackTrace { get; set; }

  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
