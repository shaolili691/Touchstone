using System.Text.RegularExpressions;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;

/// <summary>一次请求的执行结果（调试、用例、场景步骤共用）。</summary>
public class ApiRunResult
{
  public string Protocol { get; set; } = ApiCodes.Http;
  /// <summary>SUCCESS：请求发出且全部断言通过；ERROR：其它</summary>
  public string Status { get; set; } = QaCodes.Error;
  public long DurationMs { get; set; }
  /// <summary>变量替换后实际发出的请求</summary>
  public JsonNode? Request { get; set; }
  /// <summary>HTTP 为 ProbeResult；DNS / DHCP 为 MessageExchangeResult</summary>
  public object? Response { get; set; }
  public List<AssertionOutcome> Assertions { get; set; } = new();
  public Dictionary<string, string> Extracted { get; set; } = new();
  public string? Error { get; set; }
  /// <summary>前后置脚本的输出</summary>
  public List<ScriptRunner.LogLine> Logs { get; set; } = new();
  /// <summary>脚本调用了 stopTest：场景不再执行后面的步骤</summary>
  public bool Stopped { get; set; }
}

/// <summary>
/// 接口请求执行器（design.md §7）：HTTP / DNS / DHCP 同一入口。请求 JSON 的形状：
///   HTTP：{ method, url, headers:[{key,value,enabled}], query:[..], bodyType: none|json|xml|raw|form|form-data, rest:[..], body, form:[..],
///           auth:{ type: None|Bearer|Basic|ApiKey, value, keyName }, timeoutMs, skipTlsVerify, assertions:[..], extracts:[..] }
///   DNS / DHCP：{ spec:{..}, assertions:[..], extracts:[..] }
/// 变量 {{name}} 的取值顺序：前面步骤提取的变量 &gt; 场景变量 &gt; 环境变量 &gt; 项目全局参数。
/// 选了环境时（UseEnvironmentAsync）：相对 URL 按环境的 HTTP 配置补上域名，补全局 / 环境请求头，套用 Host 映射，
/// 执行环境的前后置（包在请求自己的前后置外面）和环境断言。请求与环境的前后置：SCRIPT（内联或公共脚本）/ WAIT。
/// </summary>
public class ApiRequestRunner
{
  public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
  {
    Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter() },
  };

  private readonly AppDbContext _db;
  private readonly HttpProtocolClient _http;
  private readonly AssertionEvaluator _assertions;
  private readonly VariableResolver _variables;
  private readonly MessageProtocolRunner _messages;
  private readonly ScriptRunner _scripts;
  private EnvConfig _global = new();
  private EnvConfig? _env;
  private bool _envLoaded;

  private readonly PluginManager _plugins;

  public ApiRequestRunner(AppDbContext db, HttpProtocolClient http, AssertionEvaluator assertions, VariableResolver variables, MessageProtocolRunner messages, ScriptRunner scripts, PluginManager plugins)
  {
    _db = db; _http = http; _assertions = assertions; _variables = variables; _messages = messages; _scripts = scripts; _plugins = plugins;
  }

  /// <summary>当前选用的环境（ID 与名称），报告里记一份。</summary>
  public int? EnvironmentId { get; private set; }
  public string? EnvironmentName { get; private set; }

  /// <summary>选用环境（空 = 只用全局参数）。不存在的环境报 environment.notFound。</summary>
  public async Task<bool> UseEnvironmentAsync(int? environmentId)
  {
    var global = await EnvironmentService.EnsureGlobalAsync(_db);
    _global = EnvironmentService.Parse(global.ConfigJson);
    _env = null; EnvironmentId = null; EnvironmentName = null;
    if (environmentId != null)
    {
      var e = await _db.ProjectEnvironments.AsNoTracking().FirstOrDefaultAsync(x => x.Id == environmentId && x.Kind == EnvironmentKinds.Environment);
      if (e == null) return false;
      _env = EnvironmentService.Parse(e.ConfigJson);
      EnvironmentId = e.Id; EnvironmentName = e.Name;
    }
    _envLoaded = true;
    return true;
  }

  private async Task EnsureEnvAsync() { if (!_envLoaded) await UseEnvironmentAsync(null); }

  public static string NormalizeProtocol(string? p)
  {
    var up = (p ?? "").Trim().ToUpperInvariant();
    return ApiCodes.Protocols.Contains(up) || PluginManager.IsKnown(up) ? up : ApiCodes.Http;
  }

  public static bool IsPluginProtocol(string protocol) => !ApiCodes.Protocols.Contains(protocol);

  /// <summary>变量初值：全局参数，再由所选环境的变量覆盖。</summary>
  public async Task<Dictionary<string, string>> GlobalScopeAsync()
  {
    await EnsureEnvAsync();
    var scope = new Dictionary<string, string>();
    foreach (var v in _global.Variables.Concat(_env?.Variables ?? new()).Where(v => v.Enabled && !string.IsNullOrWhiteSpace(v.Key))) scope[v.Key.Trim()] = v.Value ?? "";
    return scope;
  }

  private static List<T> ListOf<T>(JsonNode? node)
  {
    if (node is not JsonArray) return new();
    try { return node.Deserialize<List<T>>(Json) ?? new(); } catch (JsonException) { return new(); }
  }

  private static string? Str(JsonNode? node, string name) => node?[name] is JsonValue v && v.TryGetValue<string>(out var s) ? s : node?[name]?.ToString();

  private static Dictionary<string, string> Pairs(JsonNode? node)
  {
    var result = new Dictionary<string, string>();
    if (node is not JsonArray arr) return result;
    foreach (var item in arr)
    {
      if (item == null) continue;
      if (item["enabled"] is JsonValue e && e.TryGetValue<bool>(out var on) && !on) continue;
      var key = Str(item, "key")?.Trim();
      if (string.IsNullOrEmpty(key)) continue;
      result[key] = Str(item, "value") ?? "";
    }
    return result;
  }

  /// <summary>列表显示用的"方法 / 路径"摘要。</summary>
  public static (string? method, string? path) Summary(string protocol, string requestJson)
  {
    JsonNode? n;
    try { n = JsonNode.Parse(string.IsNullOrWhiteSpace(requestJson) ? "{}" : requestJson); } catch (JsonException) { return (null, null); }
    string? Cut(string? s, int max) => s == null ? null : s.Length > max ? s[..max] : s;
    switch (protocol)
    {
      case ApiCodes.Dns:
        return (Cut(Str(n?["spec"], "type") ?? "A", 20), Cut($"{Str(n?["spec"], "server")} {Str(n?["spec"], "name")}".Trim(), 500));
      case ApiCodes.Dhcp:
        return (Cut(Str(n?["spec"], "messageType") ?? "Discover", 20), Cut(Str(n?["spec"], "target") is { Length: > 0 } t ? t : "broadcast", 500));
      case var plugin when IsPluginProtocol(plugin):
        // 插件：方法位置显示协议名，路径取表单里第一个非空值
        var first = (n?["spec"] as JsonObject)?.Select(kv => kv.Value?.ToString()).FirstOrDefault(v => !string.IsNullOrWhiteSpace(v));
        return (Cut(plugin, 20), Cut(first ?? "", 500));
      default:
        return (Cut((Str(n, "method") ?? "GET").ToUpperInvariant(), 20), Cut(Str(n, "url") ?? "", 500));
    }
  }

  /// <param name="moduleId">接口所在模块（环境 HTTP 配置"按模块启用"时用）</param>
  public async Task<ApiRunResult> RunAsync(string protocol, string requestJson, IDictionary<string, string> scope, CancellationToken ct = default, int? moduleId = null)
  {
    await EnsureEnvAsync();
    protocol = NormalizeProtocol(protocol);
    var result = new ApiRunResult { Protocol = protocol };
    JsonNode node;
    try { node = JsonNode.Parse(string.IsNullOrWhiteSpace(requestJson) ? "{}" : requestJson) ?? new JsonObject(); }
    catch (JsonException) { result.Error = "Request is not valid JSON."; return result; }
    var rules = ListOf<AssertionRule>(node["assertions"]);
    if (_env != null) rules.AddRange(_env.Assertions);
    var extracts = ListOf<ExtractRule>(node["extracts"]);
    var pre = (_env?.PreProcessors ?? new()).Concat(ListOf<EnvProcessor>(node["preProcessors"])).Where(p => p.Enabled).ToList();
    var post = ListOf<EnvProcessor>(node["postProcessors"]).Concat(_env?.PostProcessors ?? new()).Where(p => p.Enabled).ToList();

    try
    {
      // 前置：脚本可以改请求（method / url / headers / query / body）和变量
      if (pre.Count > 0)
      {
        var req = protocol == ApiCodes.Http ? ScriptRequestOf(node) : null;
        foreach (var p in pre)
        {
          var r = await RunProcessorAsync(p, scope, req, null, result, ct);
          if (r?.Request is JsonObject changed) req = changed;
          if (result.Stopped || r is { Success: false }) break;
        }
        if (req != null) ApplyScriptRequest(node, req);
        if (result.Stopped || result.Error != null) { result.Status = QaCodes.Error; return result; }
      }
      if (protocol == ApiCodes.Http) await RunHttpAsync(node, scope, rules, extracts, result, ct, moduleId);
      else if (IsPluginProtocol(protocol)) await RunPluginAsync(protocol, node, scope, rules, extracts, result, ct);
      else
      {
        var spec = node["spec"]?.ToJsonString() ?? "{}";
        var outcome = await _messages.RunAsync(protocol == ApiCodes.Dns ? "Dns" : "Dhcp", spec, scope, rules, extracts, ct);
        result.Request = JsonNode.Parse(outcome.ResolvedSpec);
        result.Response = outcome.Result;
        result.DurationMs = outcome.Result.DurationMs;
        result.Assertions = outcome.Outcomes;
        result.Extracted = outcome.Extracted;
        result.Error = outcome.Result.Success ? null : outcome.Result.Error;
        result.Status = outcome.Passed ? QaCodes.Success : QaCodes.Error;
      }
    }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or FormatException or UriFormatException or JsonException)
    {
      result.Error = ex.Message;
      result.Status = QaCodes.Error;
      return result;
    }

    // 后置：脚本读响应、写变量、加断言；变量变化当作提取结果，供后续步骤使用
    if (post.Count > 0 && result.Response != null)
    {
      var resp = JsonSerializer.SerializeToNode(ScriptResponseOf(result), Json);
      foreach (var p in post)
      {
        var r = await RunProcessorAsync(p, scope, null, resp, result, ct);
        if (result.Stopped || r is { Success: false }) break;
      }
      if (result.Assertions.Any(a => !a.Passed) || result.Error != null) result.Status = QaCodes.Error;
    }
    return result;
  }

  // ---------------- 前后置处理器 ----------------

  private static JsonObject ScriptRequestOf(JsonNode node) => new()
  {
    ["method"] = (Str(node, "method") ?? "GET").ToUpperInvariant(),
    ["url"] = Str(node, "url") ?? "",
    ["headers"] = new JsonObject(Pairs(node["headers"]).Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)JsonValue.Create(kv.Value)))),
    ["query"] = new JsonObject(Pairs(node["query"]).Select(kv => KeyValuePair.Create(kv.Key, (JsonNode?)JsonValue.Create(kv.Value)))),
    ["body"] = Str(node, "body"),
  };

  /// <summary>把脚本改过的请求写回请求 JSON（请求头、参数整体替换为脚本里的结果）。</summary>
  private static void ApplyScriptRequest(JsonNode node, JsonObject req)
  {
    if (Str(req, "method") is { Length: > 0 } m) node["method"] = m.ToUpperInvariant();
    if (Str(req, "url") is { } u) node["url"] = u;
    JsonArray KvArray(JsonNode? o) => new(((o as JsonObject) ?? new JsonObject()).Select(kv => (JsonNode?)new JsonObject { ["key"] = kv.Key, ["value"] = kv.Value?.ToString() ?? "", ["enabled"] = true }).ToArray());
    node["headers"] = KvArray(req["headers"]);
    node["query"] = KvArray(req["query"]);
    if (req.ContainsKey("body")) node["body"] = req["body"]?.ToString();
  }

  private static object ScriptResponseOf(ApiRunResult r) => r.Response switch
  {
    ProbeResult p => new { status = p.StatusCode, headers = p.Headers, body = (string?)p.Body, durationMs = p.DurationMs },
    _ => new { status = (int?)null, headers = new Dictionary<string, string>(), body = (string?)JsonSerializer.Serialize(r.Response, Json), durationMs = r.DurationMs },
  };

  /// <summary>执行一个处理器；脚本的日志、断言、变量写入结果与 scope。</summary>
  private async Task<ScriptRunner.Result?> RunProcessorAsync(EnvProcessor p, IDictionary<string, string> scope, JsonObject? request, JsonNode? response, ApiRunResult result, CancellationToken ct)
  {
    if (p.Type == "WAIT")
    {
      var ms = Math.Clamp(p.WaitMs ?? 0, 0, 60000);
      if (ms > 0) await Task.Delay(ms, ct);
      return null;
    }
    string? script = p.Script;
    var parameters = new Dictionary<string, string>();
    if (p.Source == "COMMON")
    {
      var common = p.CommonScriptId == null ? null : await _db.CommonScripts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == p.CommonScriptId, ct);
      if (common == null) { result.Error = $"Common script #{p.CommonScriptId} does not exist."; return new ScriptRunner.Result { Success = false }; }
      script = common.Script;
      foreach (var cp in System.Text.Json.JsonSerializer.Deserialize<List<CommonScriptsController.ParamItem>>(common.ParamsJson ?? "[]", Json) ?? new())
        parameters[cp.Name] = cp.Value ?? "";
    }
    foreach (var kv in p.Params ?? new()) if (!string.IsNullOrWhiteSpace(kv.Key) && kv.Enabled != false) parameters[kv.Key.Trim()] = _variables.Resolve(kv.Value ?? "", scope);
    var r = _scripts.Run(script ?? "", new ScriptRunner.Context { Vars = new Dictionary<string, string>(scope), Params = parameters, Request = request, Response = response });
    var label = string.IsNullOrWhiteSpace(p.Name) ? "script" : p.Name;
    result.Logs.AddRange(r.Logs.Select(l => l with { Message = $"[{label}] {l.Message}" }));
    result.Assertions.AddRange(r.Assertions);
    foreach (var (k, v) in r.Vars) if (!scope.TryGetValue(k, out var old) || old != v) { scope[k] = v; result.Extracted[k] = v; }
    foreach (var k in scope.Keys.Except(r.Vars.Keys).ToList()) scope.Remove(k);
    if (!r.Success) result.Error = $"[{label}] {r.Error}";
    if (r.Stopped) { result.Stopped = true; result.Logs.Add(new ScriptRunner.LogLine("WARN", $"[{label}] stopTest: {r.StopMessage}", DateTime.UtcNow)); }
    return r;
  }

  // ---------------- 环境：域名、请求头、Host ----------------

  /// <summary>相对 URL 按环境的 HTTP 配置补全：先找匹配模块 / 路径的配置，再用"无条件"的配置。</summary>
  private string ApplyEnvironmentUrl(string url, int? moduleId, Dictionary<string, string> headers)
  {
    void AddHeaders(IEnumerable<KeyValueItem>? items)
    {
      foreach (var h in items ?? Enumerable.Empty<KeyValueItem>())
        if (!string.IsNullOrWhiteSpace(h.Key) && h.Enabled != false && !headers.Keys.Any(k => string.Equals(k, h.Key.Trim(), StringComparison.OrdinalIgnoreCase)))
          headers[h.Key.Trim()] = h.Value ?? "";
    }
    AddHeaders(_env?.Headers);
    AddHeaders(_global.Headers);
    if (_env == null || url.Contains("://")) return url;
    var path = url.StartsWith('/') ? url : "/" + url;
    EnvHttp? pick = _env.Http.FirstOrDefault(h => h.Condition == "MODULE" && moduleId != null && (h.ModuleIds ?? new()).Contains(moduleId.Value))
      ?? _env.Http.FirstOrDefault(h => h.Condition == "PATH" && !string.IsNullOrEmpty(h.Path) && path.StartsWith(h.Path!, StringComparison.OrdinalIgnoreCase))
      ?? _env.Http.FirstOrDefault(h => h.Condition is "NONE" or "" or null);
    if (pick == null || string.IsNullOrWhiteSpace(pick.Host)) return url;
    AddHeaders(pick.Headers?.Select(h => h));
    var host = pick.Host.Trim().TrimEnd('/');
    if (host.Contains("://")) host = host[(host.IndexOf("://") + 3)..];
    return $"{(pick.Protocol == "https" ? "https" : "http")}://{host}{path}";
  }

  /// <summary>Host 映射：URL 的主机名命中时改连映射的 IP，原主机名放进 Host 头。</summary>
  private string ApplyHosts(string url, Dictionary<string, string> headers)
  {
    if (_env == null || _env.Hosts.Count == 0 || !Uri.TryCreate(url, UriKind.Absolute, out var uri)) return url;
    var map = _env.Hosts.FirstOrDefault(h => h.Enabled && string.Equals(h.Domain.Trim(), uri.Host, StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(h.Ip));
    if (map == null) return url;
    if (!headers.Keys.Any(k => k.Equals("Host", StringComparison.OrdinalIgnoreCase))) headers["Host"] = uri.IsDefaultPort ? uri.Host : $"{uri.Host}:{uri.Port}";
    return new UriBuilder(uri) { Host = map.Ip.Trim() }.Uri.ToString();
  }

  private async Task RunHttpAsync(JsonNode node, IDictionary<string, string> scope, List<AssertionRule> rules, List<ExtractRule> extracts, ApiRunResult result, CancellationToken ct, int? moduleId = null)
  {
    var bodyType = (Str(node, "bodyType") ?? "none").ToLowerInvariant();
    string? body = bodyType switch
    {
      "none" or "form-data" => null,
      "form" => string.Join("&", Pairs(node["form"]).Select(kv => $"{Uri.EscapeDataString(kv.Key)}={Uri.EscapeDataString(_variables.Resolve(kv.Value, scope))}")),
      _ => Str(node, "body"),
    };
    var auth = node["auth"];
    var authType = Enum.TryParse<AuthType>(Str(auth, "type") ?? "None", true, out var at) ? at : AuthType.None;
    var url = (Str(node, "url") ?? "").Trim();
    if (url.Length == 0) throw new ArgumentException("URL is required.");
    // REST 参数：URL 里的 {name} 换成同名参数的值（不动 {{变量}}）
    foreach (var kv in Pairs(node["rest"]))
      url = Regex.Replace(url, @"(?<!\{)\{" + Regex.Escape(kv.Key) + @"\}(?!\})", _ => Uri.EscapeDataString(_variables.Resolve(kv.Value, scope)));
    var probe = new ProbeRequest
    {
      Protocol = ProtocolType.Http,
      Method = (Str(node, "method") ?? "GET").ToUpperInvariant(),
      Url = url,
      Headers = Pairs(node["headers"]),
      QueryParams = Pairs(node["query"]),
      Body = body,
      BodyType = bodyType == "none" ? null : bodyType,
      FormData = bodyType == "form-data" ? Pairs(node["form"]) : new(),
      AuthType = authType,
      AuthValue = Str(auth, "value"),
      AuthKeyName = Str(auth, "keyName"),
      TimeoutMs = int.TryParse(Str(node, "timeoutMs"), out var t) && t > 0 ? Math.Min(t, 600000) : 10000,
      SkipTlsVerify = bool.TryParse(Str(node, "skipTlsVerify"), out var skip) && skip,
    };
    probe.Url = ApplyEnvironmentUrl(probe.Url, moduleId, probe.Headers);
    var resolved = _variables.ResolveRequest(probe, scope);
    // 没写协议头的 URL 按 http:// 处理（与调试页习惯一致）
    if (!resolved.Url.Contains("://")) resolved.Url = "http://" + resolved.Url;
    resolved.Url = ApplyHosts(resolved.Url, resolved.Headers);
    result.Request = JsonSerializer.SerializeToNode(resolved, Json);
    var response = await _http.SendAsync(resolved, ct);
    result.Response = response;
    result.DurationMs = response.DurationMs;
    if (!response.Success) { result.Error = response.ErrorMessage; result.Status = QaCodes.Error; return; }
    result.Assertions = _assertions.Evaluate(rules, response);
    foreach (var rule in extracts.Where(r => !string.IsNullOrWhiteSpace(r.VariableName)))
    {
      string? value = null;
      if (string.Equals(rule.Source, "Header", StringComparison.OrdinalIgnoreCase))
        value = response.Headers.FirstOrDefault(h => string.Equals(h.Key, rule.Path, StringComparison.OrdinalIgnoreCase)).Value;
      else if (string.Equals(rule.Source, "StatusCode", StringComparison.OrdinalIgnoreCase))
        value = response.StatusCode?.ToString();
      else if (JsonPathLite.TryGetValue(response.Body ?? "", rule.Path, out var v)) value = v;
      if (value != null) result.Extracted[rule.VariableName.Trim()] = value;
    }
    result.Status = result.Assertions.All(a => a.Passed) ? QaCodes.Success : QaCodes.Error;
  }

  /// <summary>插件协议：表单值（解析变量后）交给插件，响应按 HTTP 的方式做断言与提取。</summary>
  private async Task RunPluginAsync(string protocol, JsonNode node, IDictionary<string, string> scope, List<AssertionRule> rules, List<ExtractRule> extracts, ApiRunResult result, CancellationToken ct)
  {
    var orgId = await _db.Projects.IgnoreQueryFilters().Where(p => p.Id == _db.CurrentProjectId).Select(p => p.OrganizationId).FirstOrDefaultAsync(ct);
    var loaded = _plugins.GetByProtocol(protocol);
    if (loaded == null || !await PluginsController.UsableAsync(_db, protocol, orgId))
    {
      result.Error = $"The protocol plugin '{protocol}' is not installed, disabled or not available to this organization.";
      result.Status = QaCodes.Error;
      return;
    }
    var values = new Dictionary<string, string>();
    if (node["spec"] is JsonObject spec)
      foreach (var (k, v) in spec)
        values[k] = _variables.Resolve(v switch { null => "", JsonValue jv when jv.TryGetValue<bool>(out var b) => b ? "true" : "false", _ => v is JsonValue ? v.ToString() : v.ToJsonString() }, scope);
    var timeout = int.TryParse(Str(node, "timeoutMs"), out var t) && t > 0 ? Math.Min(t, 600000) : 10000;
    foreach (var f in loaded.Instance.Fields.Where(f => f.Required))
      if (string.IsNullOrWhiteSpace(values.GetValueOrDefault(f.Key))) throw new ArgumentException($"{f.Label} is required.");
    result.Request = JsonSerializer.SerializeToNode(new { protocol, plugin = loaded.Instance.Name, values, timeoutMs = timeout }, Json);
    var sw = System.Diagnostics.Stopwatch.StartNew();
    var probe = new PluginProbeResult();
    using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
    cts.CancelAfter(timeout);
    try
    {
      var r = await loaded.Instance.ExecuteAsync(new TestTools.Plugin.PluginRequest { Values = values, TimeoutMs = timeout }, cts.Token)
        ?? new TestTools.Plugin.PluginResponse { Success = false, Error = "The plugin returned no response." };
      probe.Success = r.Success; probe.ErrorMessage = r.Error; probe.StatusCode = r.StatusCode; probe.Body = r.Body; probe.Headers = r.Headers ?? new(); probe.Summary = r.Summary;
    }
    catch (OperationCanceledException) when (!ct.IsCancellationRequested) { probe.Success = false; probe.ErrorMessage = $"Timed out after {timeout} ms."; }
    catch (Exception ex) when (ex is not OperationCanceledException) { probe.Success = false; probe.ErrorMessage = ex.Message; }
    probe.DurationMs = sw.ElapsedMilliseconds;
    result.Response = probe;
    result.DurationMs = probe.DurationMs;
    if (!probe.Success) { result.Error = probe.ErrorMessage ?? "The plugin reported a failure."; result.Status = QaCodes.Error; return; }
    result.Assertions = _assertions.Evaluate(rules, probe);
    foreach (var rule in extracts.Where(r => !string.IsNullOrWhiteSpace(r.VariableName)))
    {
      string? value = null;
      if (string.Equals(rule.Source, "Header", StringComparison.OrdinalIgnoreCase))
        value = probe.Headers.FirstOrDefault(h => string.Equals(h.Key, rule.Path, StringComparison.OrdinalIgnoreCase)).Value;
      else if (string.Equals(rule.Source, "StatusCode", StringComparison.OrdinalIgnoreCase))
        value = probe.StatusCode?.ToString();
      else if (JsonPathLite.TryGetValue(probe.Body ?? "", rule.Path, out var v)) value = v;
      if (value != null) result.Extracted[rule.VariableName.Trim()] = value;
    }
    result.Status = result.Assertions.All(a => a.Passed) ? QaCodes.Success : QaCodes.Error;
  }

  // ---------------- 用例、场景执行 → 报告 ----------------

  private static ApiReportStep StepOf(int sort, string name, string type, ApiRunResult r) => new()
  {
    Sort = sort, Name = name.Length > 255 ? name[..255] : name, StepType = type, Protocol = r.Protocol, Status = r.Status, DurationMs = r.DurationMs,
    RequestJson = r.Request?.ToJsonString(), ResponseJson = r.Response == null ? null : JsonSerializer.Serialize(r.Response, Json),
    AssertionsJson = JsonSerializer.Serialize(r.Assertions, Json), ExtractedJson = JsonSerializer.Serialize(r.Extracted, Json),
    LogsJson = r.Logs.Count == 0 ? null : JsonSerializer.Serialize(r.Logs, Json),
    Error = r.Error?.Length > 2000 ? r.Error[..2000] : r.Error,
  };

  private static void Finish(ApiReport report, List<ApiReportStep> steps, DateTime start)
  {
    report.EndTime = DateTime.UtcNow;
    report.DurationMs = (long)(report.EndTime.Value - start).TotalMilliseconds;
    report.StepTotal = steps.Count;
    report.StepSuccess = steps.Count(s => s.Status == QaCodes.Success);
    report.StepError = steps.Count(s => s.Status == QaCodes.Error);
    report.StepSkipped = steps.Count(s => s.Status == ApiCodes.Skipped);
    foreach (var s in steps)
    {
      var outcomes = string.IsNullOrEmpty(s.AssertionsJson) ? new() : JsonSerializer.Deserialize<List<AssertionOutcome>>(s.AssertionsJson, Json) ?? new();
      report.AssertionTotal += outcomes.Count;
      report.AssertionPass += outcomes.Count(o => o.Passed);
    }
    report.Status = report.StepError == 0 && report.StepSuccess > 0 ? QaCodes.Success : QaCodes.Error;
  }

  /// <summary>执行一个接口用例并生成报告。</summary>
  public async Task<ApiReport> RunCaseAsync(ApiTestCase c, string protocol, string triggerMode, string user, CancellationToken ct = default)
  {
    var start = DateTime.UtcNow;
    var moduleId = await _db.ApiDefinitions.AsNoTracking().Where(d => d.Id == c.DefinitionId).Select(d => d.ModuleId).FirstOrDefaultAsync(ct);
    var r = await RunAsync(protocol, c.RequestJson, await GlobalScopeAsync(), ct, moduleId);
    var report = new ApiReport { Name = c.Name, Type = ApiCodes.ReportCase, ResourceId = c.Id, ResourceNum = c.Num, TriggerMode = triggerMode, StartTime = start, CreatedBy = user, EnvironmentId = EnvironmentId, EnvironmentName = EnvironmentName };
    var steps = new List<ApiReportStep> { StepOf(1, c.Name, ApiCodes.StepCase, r) };
    Finish(report, steps, start);
    _db.ApiReports.Add(report);
    await _db.SaveChangesAsync(ct);
    steps.ForEach(s => s.ReportId = report.Id);
    _db.ApiReportSteps.AddRange(steps);
    c.LastReportStatus = report.Status; c.LastReportId = report.Id;
    await _db.SaveChangesAsync(ct);
    return report;
  }

  public class ScenarioStep
  {
    public string? Id { get; set; }
    public string Type { get; set; } = ApiCodes.StepCustom;
    public int? RefId { get; set; }
    public string? Name { get; set; }
    public string? Protocol { get; set; }
    public JsonNode? Request { get; set; }
    public bool Enabled { get; set; } = true;
  }

  public static List<ScenarioStep> StepsOf(string? json)
  {
    if (string.IsNullOrWhiteSpace(json)) return new();
    try { return JsonSerializer.Deserialize<List<ScenarioStep>>(json, Json) ?? new(); } catch (JsonException) { return new(); }
  }

  /// <summary>按顺序执行场景步骤；前一步提取的变量供后续步骤使用。失败即停时，后面的步骤记为跳过。</summary>
  public async Task<ApiReport> RunScenarioAsync(ApiScenario s, string triggerMode, string user, CancellationToken ct = default)
  {
    var start = DateTime.UtcNow;
    var scope = await GlobalScopeAsync();
    foreach (var v in ListOf<KeyValueItem>(string.IsNullOrWhiteSpace(s.VariablesJson) ? null : JsonNode.Parse(s.VariablesJson)))
      if (!string.IsNullOrWhiteSpace(v.Key) && v.Enabled != false) scope[v.Key.Trim()] = v.Value ?? "";
    var steps = new List<ApiReportStep>();
    var stop = false;
    var sort = 0;
    foreach (var step in StepsOf(s.StepsJson).Where(x => x.Enabled))
    {
      sort++;
      string protocol, request, name;
      int? moduleId = null;
      if (step.Type == ApiCodes.StepCase && step.RefId != null)
      {
        var c = await _db.ApiTestCases.AsNoTracking().FirstOrDefaultAsync(x => x.Id == step.RefId && !x.Deleted, ct);
        var d = c == null ? null : await _db.ApiDefinitions.AsNoTracking().FirstOrDefaultAsync(x => x.Id == c.DefinitionId, ct);
        if (c == null || d == null) { steps.Add(Missing(sort, step)); stop |= s.FailStop; continue; }
        (protocol, request, name, moduleId) = (d.Protocol, c.RequestJson, step.Name ?? c.Name, d.ModuleId);
      }
      else if (step.Type == ApiCodes.StepApi && step.RefId != null)
      {
        var d = await _db.ApiDefinitions.AsNoTracking().FirstOrDefaultAsync(x => x.Id == step.RefId && !x.Deleted, ct);
        if (d == null) { steps.Add(Missing(sort, step)); stop |= s.FailStop; continue; }
        (protocol, request, name, moduleId) = (d.Protocol, d.RequestJson, step.Name ?? d.Name, d.ModuleId);
      }
      else (protocol, request, name) = (NormalizeProtocol(step.Protocol), step.Request?.ToJsonString() ?? "{}", step.Name ?? "Request");

      if (stop)
      {
        steps.Add(new ApiReportStep { Sort = sort, Name = name, StepType = step.Type, Protocol = protocol, Status = ApiCodes.Skipped });
        continue;
      }
      var r = await RunAsync(protocol, request, scope, ct, moduleId);
      foreach (var (k, v) in r.Extracted) scope[k] = v;
      steps.Add(StepOf(sort, name, step.Type, r));
      if ((r.Status != QaCodes.Success && s.FailStop) || r.Stopped) stop = true;
    }
    var report = new ApiReport { Name = s.Name, Type = ApiCodes.ReportScenario, ResourceId = s.Id, ResourceNum = s.Num, TriggerMode = triggerMode, StartTime = start, CreatedBy = user, EnvironmentId = EnvironmentId, EnvironmentName = EnvironmentName };
    Finish(report, steps, start);
    _db.ApiReports.Add(report);
    await _db.SaveChangesAsync(ct);
    steps.ForEach(x => x.ReportId = report.Id);
    _db.ApiReportSteps.AddRange(steps);
    var tracked = await _db.ApiScenarios.FirstAsync(x => x.Id == s.Id, ct);
    tracked.LastReportStatus = report.Status; tracked.LastReportId = report.Id;
    await _db.SaveChangesAsync(ct);
    return report;
  }

  private static ApiReportStep Missing(int sort, ScenarioStep step) => new()
  {
    Sort = sort, Name = step.Name ?? $"#{step.RefId}", StepType = step.Type, Protocol = NormalizeProtocol(step.Protocol), Status = QaCodes.Error,
    Error = "The referenced API or case no longer exists.",
  };

  public class KeyValueItem { public string Key { get; set; } = ""; public string? Value { get; set; } public bool? Enabled { get; set; } }
}
