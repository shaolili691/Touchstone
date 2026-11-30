namespace TestTools.Plugin;

/// <summary>
/// A protocol plugin (System › Plugin). Build a class library that references this assembly
/// (with <c>Private=false</c>, the host provides it), implement this interface in a public class with a
/// parameterless constructor, and upload the .dll — or a .zip with the .dll and its own dependencies.
///
/// The host shows <see cref="Fields"/> as the request form; the values the user enters (with {{variables}} already
/// resolved) arrive in <see cref="PluginRequest.Values"/>. The response is shown like an HTTP response, and the
/// usual assertions (status code, duration, body contains, header, JSON path) and extractions apply to it.
/// </summary>
public interface IProtocolPlugin
{
  /// <summary>Protocol key shown in the protocol lists, e.g. "TCP". Letters, digits, '-' or '_'; must be unique.</summary>
  string Protocol { get; }
  /// <summary>Display name of the plugin.</summary>
  string Name { get; }
  /// <summary>Plugin version, e.g. "1.0.0".</summary>
  string Version { get; }
  /// <summary>Short description shown in the plugin list.</summary>
  string? Description { get; }
  /// <summary>Request form fields, in display order.</summary>
  IReadOnlyList<PluginField> Fields { get; }
  /// <summary>Sends one request. Throwing is allowed: the exception message is shown as the error.</summary>
  Task<PluginResponse> ExecuteAsync(PluginRequest request, CancellationToken cancellationToken);
}

/// <summary>One input on the request form.</summary>
/// <param name="Key">Value key in <see cref="PluginRequest.Values"/>.</param>
/// <param name="Label">Label shown to the user.</param>
/// <param name="Type">input | password | textarea | number | select | switch</param>
/// <param name="Required">Whether a value is required before sending.</param>
/// <param name="Default">Initial value of a new request.</param>
/// <param name="Options">Choices for <c>select</c>.</param>
/// <param name="Placeholder">Placeholder text.</param>
public record PluginField(string Key, string Label, string Type = "input", bool Required = false, string? Default = null,
  IReadOnlyList<string>? Options = null, string? Placeholder = null);

public class PluginRequest
{
  /// <summary>Form values by field key ({{variables}} resolved). Switches are "true" / "false".</summary>
  public IReadOnlyDictionary<string, string> Values { get; init; } = new Dictionary<string, string>();
  /// <summary>Timeout chosen by the user, in milliseconds.</summary>
  public int TimeoutMs { get; init; } = 10000;
}

public class PluginResponse
{
  /// <summary>False when the request could not be sent / no reply was received (the run is marked failed).</summary>
  public bool Success { get; set; } = true;
  public string? Error { get; set; }
  /// <summary>Optional status code (used by the "status code" assertion).</summary>
  public int? StatusCode { get; set; }
  /// <summary>Response body as text (used by "body contains" and JSON path).</summary>
  public string? Body { get; set; }
  public Dictionary<string, string> Headers { get; set; } = new();
  /// <summary>One-line summary shown above the response.</summary>
  public string? Summary { get; set; }
}
