using System.Text.RegularExpressions;

// DNS / DHCP 的断言与变量提取。沿用 AssertionRule / ExtractRule 的形状（Type、Path、Operator、ExpectedValue），
// 数据源由协议决定：
//   DNS : Rcode | AnswerCount | AnswerValue(Path=记录类型，可空) | Flag(Path=AA/TC/RD/RA/AD/CD，期望 true/false) | Duration
//   DHCP: ReplyType | ReplyCount | Yiaddr | OptionValue(Path=选项代码) | Duration
// 多个候选值（多条 Answer、多个应答）时，任一候选满足即通过。
public class MessageAssertionEvaluator
{
  public List<AssertionOutcome> Evaluate(string protocol, IEnumerable<AssertionRule> rules, MessageExchangeResult r)
    => rules.Select(rule => EvaluateOne(protocol, rule, r)).ToList();

  private static AssertionOutcome EvaluateOne(string protocol, AssertionRule rule, MessageExchangeResult r)
  {
    List<string> candidates;
    bool passed;
    if (rule.Type == "Duration") candidates = new() { r.DurationMs.ToString() };
    else candidates = protocol.Equals("Dns", StringComparison.OrdinalIgnoreCase) ? DnsCandidates(rule, r) : DhcpCandidates(rule, r);

    var negative = rule.Operator is "NotEquals" or "NotContains";
    passed = negative
      ? candidates.Count > 0 && candidates.All(c => AssertionEvaluator.Compare(c, rule.ExpectedValue, rule.Operator))
      : candidates.Any(c => AssertionEvaluator.Compare(c, rule.ExpectedValue, rule.Operator));
    if (candidates.Count == 0 && negative && rule.Type is "AnswerValue" or "OptionValue") passed = true; // 不存在则"不等于/不包含"成立

    var actual = candidates.Count == 0 ? null : string.Join(", ", candidates);
    return new AssertionOutcome
    {
      Type = rule.Type, Path = rule.Path, Passed = passed, ActualValue = actual, ExpectedValue = rule.ExpectedValue,
      Message = passed ? null : $"Expected {rule.Type}{(string.IsNullOrEmpty(rule.Path) ? "" : $"[{rule.Path}]")} {rule.Operator} '{rule.ExpectedValue}' but got '{actual}'",
    };
  }

  private static List<string> DnsCandidates(AssertionRule rule, MessageExchangeResult r)
  {
    var m = r.Replies.FirstOrDefault()?.Decoded as DnsMessage;
    if (m == null) return new();
    switch (rule.Type)
    {
      case "Rcode": return new() { m.RcodeName };
      case "AnswerCount": return new() { m.Answers.Count.ToString() };
      case "AnswerValue":
        return m.Answers.Where(a => string.IsNullOrWhiteSpace(rule.Path) || a.Type.Equals(rule.Path, StringComparison.OrdinalIgnoreCase)).Select(a => a.Data).ToList();
      case "Flag":
        var on = (rule.Path ?? "").ToUpperInvariant() switch
        { "AA" => m.Aa, "TC" => m.Tc, "RD" => m.Rd, "RA" => m.Ra, "AD" => m.Ad, "CD" => m.Cd, _ => (bool?)null };
        return on == null ? new() : new() { on.Value ? "true" : "false" };
      default: return new();
    }
  }

  private static List<string> DhcpCandidates(AssertionRule rule, MessageExchangeResult r)
  {
    var msgs = r.Replies.Select(x => x.Decoded).OfType<DhcpMessage>().ToList();
    switch (rule.Type)
    {
      case "ReplyType": return msgs.Select(m => m.MessageType).ToList();
      case "ReplyCount": return new() { msgs.Count.ToString() };
      case "Yiaddr": return msgs.Select(m => m.Yiaddr).ToList();
      case "OptionValue":
        return msgs.SelectMany(m => m.Options.Where(o => o.Code.ToString() == (rule.Path ?? "").Trim()).Select(o => o.Value)).ToList();
      default: return new();
    }
  }

  /// <summary>变量提取。Source = Dns | Dhcp，Path 语法见各分支。</summary>
  public Dictionary<string, string> Extract(string protocol, IEnumerable<ExtractRule> rules, MessageExchangeResult r)
  {
    var result = new Dictionary<string, string>();
    foreach (var rule in rules)
    {
      string? v = protocol.Equals("Dns", StringComparison.OrdinalIgnoreCase) ? ExtractDns(rule.Path, r) : ExtractDhcp(rule.Path, r);
      if (v != null) result[rule.VariableName] = v;
    }
    return result;
  }

  // answer[N] | answer:TYPE（该类型的第一条） | rcode
  private static string? ExtractDns(string path, MessageExchangeResult r)
  {
    var m = r.Replies.FirstOrDefault()?.Decoded as DnsMessage;
    if (m == null) return null;
    path = path.Trim();
    if (path.Equals("rcode", StringComparison.OrdinalIgnoreCase)) return m.RcodeName;
    var idx = Regex.Match(path, @"^answer\[(\d+)\]$", RegexOptions.IgnoreCase);
    if (idx.Success) { var i = int.Parse(idx.Groups[1].Value); return i < m.Answers.Count ? m.Answers[i].Data : null; }
    if (path.StartsWith("answer:", StringComparison.OrdinalIgnoreCase))
      return m.Answers.FirstOrDefault(a => a.Type.Equals(path[7..].Trim(), StringComparison.OrdinalIgnoreCase))?.Data;
    return null;
  }

  // yiaddr | type | option:CODE（取第一个应答）
  private static string? ExtractDhcp(string path, MessageExchangeResult r)
  {
    var m = r.Replies.FirstOrDefault()?.Decoded as DhcpMessage;
    if (m == null) return null;
    path = path.Trim();
    if (path.Equals("yiaddr", StringComparison.OrdinalIgnoreCase)) return m.Yiaddr;
    if (path.Equals("type", StringComparison.OrdinalIgnoreCase)) return m.MessageType;
    if (path.StartsWith("option:", StringComparison.OrdinalIgnoreCase))
      return m.Options.FirstOrDefault(o => o.Code.ToString() == path[7..].Trim())?.Value;
    return null;
  }
}
