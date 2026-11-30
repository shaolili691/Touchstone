using System.Text.Json;
using System.Text.Json.Nodes;

public static class AuditLogHelpers
{
  private static readonly string[] SensitiveKeyMarkers =
  {
    "password", "pwd", "token", "secret", "apikey", "api_key", "authorization",
    "creditcard", "credit_card", "cvv", "ssn", "idcard", "identitycard",
  };

  private static readonly JsonSerializerOptions SerializeOptions = new()
  {
    ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles,
  };

  private static bool IsSensitiveKey(string key)
  {
    var lower = key.ToLowerInvariant();
    return SensitiveKeyMarkers.Any(marker => lower.Contains(marker));
  }

  /// <summary>
  /// Recursively masks values of sensitive-looking keys (password, token, secret, etc.)
  /// in a JSON string, so audit log entries never persist credentials in plain text.
  /// </summary>
  public static string? MaskJson(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return json;

    try
    {
      var node = JsonNode.Parse(json);
      if (node == null) return json;
      MaskNode(node);
      return node.ToJsonString(SerializeOptions);
    }
    catch
    {
      // Not valid JSON (or unparseable) — return as-is rather than losing the data.
      return json;
    }
  }

  private static void MaskNode(JsonNode? node)
  {
    if (node is JsonObject obj)
    {
      foreach (var key in obj.Select(kv => kv.Key).ToList())
      {
        if (IsSensitiveKey(key))
        {
          obj[key] = "***MASKED***";
        }
        else
        {
          MaskNode(obj[key]);
        }
      }
    }
    else if (node is JsonArray arr)
    {
      foreach (var item in arr)
      {
        MaskNode(item);
      }
    }
  }

  /// <summary>
  /// Serializes an object to JSON and masks sensitive fields, capped to maxLen.
  /// </summary>
  public static string? SerializeMasked(object? value, int maxLen = 8000)
  {
    if (value == null) return null;
    var json = JsonSerializer.Serialize(value, SerializeOptions);
    return Truncate(MaskJson(json), maxLen);
  }

  private static readonly Dictionary<string, string> CategoryByOperation = new(StringComparer.OrdinalIgnoreCase)
  {
    ["Login"] = "Security",
    ["LoginFailed"] = "Security",
    ["Logout"] = "Security",
    ["PermissionChange"] = "Security",
    ["RoleChange"] = "Security",
    ["Create"] = "Data",
    ["Update"] = "Data",
    ["Delete"] = "Data",
    ["View"] = "Data",
    ["Export"] = "Data",
    ["Import"] = "Data",
    ["Upload"] = "File",
    ["Download"] = "File",
    ["Approve"] = "Approval",
    ["Reject"] = "Approval",
    ["Submit"] = "Approval",
    ["Recall"] = "Approval",
    ["Configuration"] = "Configuration",
  };

  public static string InferCategory(string operation)
  {
    return CategoryByOperation.TryGetValue(operation ?? "", out var category) ? category : "General";
  }

  /// <summary>
  /// Best-effort User-Agent parsing (no external library): good enough to populate
  /// Browser/BrowserVersion/OperatingSystem/Device for display purposes.
  /// </summary>
  public static (string? Browser, string? BrowserVersion, string? OperatingSystem, string? Device) ParseUserAgent(string? userAgent)
  {
    if (string.IsNullOrWhiteSpace(userAgent)) return (null, null, null, null);

    string? browser = null, browserVersion = null, os = null;
    var device = userAgent.Contains("Mobile", StringComparison.OrdinalIgnoreCase) ? "Mobile" : "Desktop";

    var browserPatterns = new (string Name, string Marker)[]
    {
      ("Edge", "Edg/"),
      ("Chrome", "Chrome/"),
      ("Firefox", "Firefox/"),
      ("Safari", "Version/"),
    };
    foreach (var (name, marker) in browserPatterns)
    {
      var idx = userAgent.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
      if (idx >= 0)
      {
        browser = name;
        var versionStart = idx + marker.Length;
        var versionEnd = userAgent.IndexOfAny(new[] { ' ', ')', ';' }, versionStart);
        browserVersion = versionEnd > versionStart
          ? userAgent.Substring(versionStart, versionEnd - versionStart)
          : userAgent.Substring(versionStart);
        break;
      }
    }

    if (userAgent.Contains("Windows", StringComparison.OrdinalIgnoreCase)) os = "Windows";
    else if (userAgent.Contains("Mac OS", StringComparison.OrdinalIgnoreCase)) os = "macOS";
    else if (userAgent.Contains("Android", StringComparison.OrdinalIgnoreCase)) os = "Android";
    else if (userAgent.Contains("iPhone", StringComparison.OrdinalIgnoreCase) || userAgent.Contains("iPad", StringComparison.OrdinalIgnoreCase)) os = "iOS";
    else if (userAgent.Contains("Linux", StringComparison.OrdinalIgnoreCase)) os = "Linux";

    return (browser, browserVersion, os, device);
  }

  public static string? Truncate(string? value, int maxLen)
  {
    if (string.IsNullOrEmpty(value) || value.Length <= maxLen) return value;
    return value.Substring(0, maxLen) + "…(truncated)";
  }

  /// <summary>
  /// Compares two JSON objects (already-masked strings are fine) and returns a JSON
  /// array of the top-level property names whose values differ, or null if either
  /// side isn't a JSON object.
  /// </summary>
  public static string? ComputeChangedFields(string? oldJson, string? newJson)
  {
    if (string.IsNullOrWhiteSpace(oldJson) || string.IsNullOrWhiteSpace(newJson)) return null;

    try
    {
      var oldObj = JsonNode.Parse(oldJson) as JsonObject;
      var newObj = JsonNode.Parse(newJson) as JsonObject;
      if (oldObj == null || newObj == null) return null;

      var changed = new List<string>();
      var allKeys = oldObj.Select(kv => kv.Key).Union(newObj.Select(kv => kv.Key));
      foreach (var key in allKeys)
      {
        var oldVal = oldObj[key]?.ToJsonString();
        var newVal = newObj[key]?.ToJsonString();
        if (oldVal != newVal)
        {
          changed.Add(key);
        }
      }

      return changed.Count > 0 ? JsonSerializer.Serialize(changed) : null;
    }
    catch
    {
      return null;
    }
  }
}
