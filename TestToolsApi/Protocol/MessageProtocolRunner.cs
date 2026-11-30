using System.Text.Json;
using System.Text.Json.Nodes;

public class MessageRunOutcome
{
  public MessageExchangeResult Result { get; set; } = new();
  public List<AssertionOutcome> Outcomes { get; set; } = new();
  public Dictionary<string, string> Extracted { get; set; } = new();
  /// <summary>变量替换之后实际发出的规格</summary>
  public string ResolvedSpec { get; set; } = "{}";
  /// <summary>传输层成功且全部断言通过</summary>
  public bool Passed => Result.Success && Outcomes.All(o => o.Passed);
}

// DNS / DHCP 的"规格 + 变量 + 发送 + 断言 + 提取"一次完整执行，供调试页和用例执行器共用。
public class MessageProtocolRunner
{
  private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true };
  private readonly DnsMessageClient _dns;
  private readonly DhcpMessageClient _dhcp;
  private readonly MessageAssertionEvaluator _assertions;
  private readonly VariableResolver _variables;

  public MessageProtocolRunner(DnsMessageClient dns, DhcpMessageClient dhcp, MessageAssertionEvaluator assertions, VariableResolver variables)
  {
    _dns = dns; _dhcp = dhcp; _assertions = assertions; _variables = variables;
  }

  public static bool IsMessageProtocol(string? protocol) =>
    string.Equals(protocol, "Dns", StringComparison.OrdinalIgnoreCase) || string.Equals(protocol, "Dhcp", StringComparison.OrdinalIgnoreCase);

  public async Task<MessageRunOutcome> RunAsync(string protocol, string specJson, IDictionary<string, string> scope,
    IEnumerable<AssertionRule> rules, IEnumerable<ExtractRule> extractRules, CancellationToken ct = default)
  {
    var node = JsonNode.Parse(string.IsNullOrWhiteSpace(specJson) ? "{}" : specJson) ?? new JsonObject();
    ResolveStrings(node, scope);
    var resolved = node.ToJsonString();
    var outcome = new MessageRunOutcome { ResolvedSpec = resolved };

    if (protocol.Equals("Dns", StringComparison.OrdinalIgnoreCase))
      outcome.Result = await _dns.ExchangeAsync(JsonSerializer.Deserialize<DnsRequestSpec>(resolved, Json) ?? new(), ct);
    else if (protocol.Equals("Dhcp", StringComparison.OrdinalIgnoreCase))
      outcome.Result = await _dhcp.ExchangeAsync(JsonSerializer.Deserialize<DhcpRequestSpec>(resolved, Json) ?? new(), ct);
    else throw new ArgumentException($"Not a message protocol: {protocol}");

    // 传输失败（超时、绑定失败）时没有响应可断言：只记录错误，用例判为 Error
    if (outcome.Result.Replies.Count == 0) return outcome;
    outcome.Outcomes = _assertions.Evaluate(protocol, rules, outcome.Result);
    outcome.Extracted = _assertions.Extract(protocol, extractRules, outcome.Result);
    return outcome;
  }

  // 把 JSON 里所有字符串值中的 {{var}} 替换掉（数字、布尔不动）
  private void ResolveStrings(JsonNode? node, IDictionary<string, string> scope)
  {
    if (node is JsonObject o)
      foreach (var k in o.Select(kv => kv.Key).ToList())
      {
        if (o[k] is JsonValue v && v.TryGetValue<string>(out var s)) o[k] = _variables.Resolve(s, scope);
        else ResolveStrings(o[k], scope);
      }
    else if (node is JsonArray a)
      for (int i = 0; i < a.Count; i++)
      {
        if (a[i] is JsonValue v && v.TryGetValue<string>(out var s)) a[i] = _variables.Resolve(s, scope);
        else ResolveStrings(a[i], scope);
      }
  }
}
