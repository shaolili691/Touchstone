using System.Text.RegularExpressions;

// 解析 {{key}} 占位符。优先级（由高到低）：运行时提取变量 > VersionParameter > GlobalParameter，
// 由调用方（TestRunExecutor）按此顺序构建合并后的 scope 字典再传入。
public class VariableResolver
{
  private static readonly Regex Pattern = new(@"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}", RegexOptions.Compiled);

  public string Resolve(string? input, IDictionary<string, string> variables)
  {
    if (string.IsNullOrEmpty(input)) return input ?? string.Empty;

    return Pattern.Replace(input, match =>
    {
      var key = match.Groups[1].Value;
      if (variables.TryGetValue(key, out var value)) return value;
      throw new InvalidOperationException($"Unresolved variable: {{{{{key}}}}}");
    });
  }

  public ProbeRequest ResolveRequest(ProbeRequest request, IDictionary<string, string> variables)
  {
    var resolved = new ProbeRequest
    {
      Protocol = request.Protocol,
      Method = request.Method,
      Url = Resolve(request.Url, variables),
      Body = request.Body != null ? Resolve(request.Body, variables) : null,
      BodyType = request.BodyType,
      AuthType = request.AuthType,
      AuthValue = request.AuthValue != null ? Resolve(request.AuthValue, variables) : null,
      AuthKeyName = request.AuthKeyName,
      TimeoutMs = request.TimeoutMs,
      SkipTlsVerify = request.SkipTlsVerify,
    };

    foreach (var kv in request.Headers) resolved.Headers[kv.Key] = Resolve(kv.Value, variables);
    foreach (var kv in request.QueryParams) resolved.QueryParams[kv.Key] = Resolve(kv.Value, variables);
    foreach (var kv in request.FormData) resolved.FormData[kv.Key] = Resolve(kv.Value, variables);

    return resolved;
  }
}
