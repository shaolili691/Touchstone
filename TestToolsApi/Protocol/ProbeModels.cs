public class ProbeRequest
{
  public ProtocolType Protocol { get; set; }
  public string Method { get; set; } = "GET";
  public string Url { get; set; } = string.Empty;
  public Dictionary<string, string> Headers { get; set; } = new();
  public Dictionary<string, string> QueryParams { get; set; } = new();
  public string? Body { get; set; }
  public string? BodyType { get; set; } // raw / json / form / xml / form-data
  /// <summary>form-data 的文本字段（multipart/form-data）。</summary>
  public Dictionary<string, string> FormData { get; set; } = new();
  public AuthType AuthType { get; set; } = AuthType.None;
  public string? AuthValue { get; set; } // bearer token / "user:pass" / api key value
  public string? AuthKeyName { get; set; } // header name for ApiKey auth, default "X-API-Key"
  public int TimeoutMs { get; set; } = 5000;
  public bool SkipTlsVerify { get; set; }
}

public class ProbeResult
{
  public bool Success { get; set; }
  public int? StatusCode { get; set; }
  public Dictionary<string, string> Headers { get; set; } = new();
  public string? Body { get; set; }
  public long DurationMs { get; set; }
  public string? ErrorMessage { get; set; }
}
