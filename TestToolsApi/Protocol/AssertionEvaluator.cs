using System.Text.RegularExpressions;

public class AssertionEvaluator
{
  public List<AssertionOutcome> Evaluate(IEnumerable<AssertionRule> rules, ProbeResult result)
  {
    return rules.Select(rule => EvaluateOne(rule, result)).ToList();
  }

  private static AssertionOutcome EvaluateOne(AssertionRule rule, ProbeResult result)
  {
    string? actual;
    bool passed;

    switch (rule.Type)
    {
      case "StatusCode":
        actual = result.StatusCode?.ToString();
        passed = Compare(actual, rule.ExpectedValue, rule.Operator);
        break;

      case "Duration":
        actual = result.DurationMs.ToString();
        passed = Compare(actual, rule.ExpectedValue, rule.Operator);
        break;

      case "BodyContains":
        actual = result.Body;
        passed = result.Body != null && result.Body.Contains(rule.ExpectedValue);
        break;

      case "BodyNotContains":
        actual = result.Body;
        passed = result.Body == null || !result.Body.Contains(rule.ExpectedValue);
        break;

      case "Header":
        result.Headers.TryGetValue(rule.Path ?? string.Empty, out actual);
        passed = Compare(actual, rule.ExpectedValue, rule.Operator);
        break;

      case "JsonPath":
        JsonPathLite.TryGetValue(result.Body ?? string.Empty, rule.Path ?? string.Empty, out actual);
        passed = Compare(actual, rule.ExpectedValue, rule.Operator);
        break;

      default:
        actual = null;
        passed = false;
        break;
    }

    return new AssertionOutcome
    {
      Type = rule.Type,
      Path = rule.Path,
      Passed = passed,
      ActualValue = actual,
      ExpectedValue = rule.ExpectedValue,
      Message = passed ? null : $"Expected {rule.Type} {rule.Operator} '{rule.ExpectedValue}' but got '{actual}'"
    };
  }

  internal static bool Compare(string? actual, string expected, string op) => op switch
  {
    "Equals" => actual == expected,
    "NotEquals" => actual != expected,
    "Contains" => actual != null && actual.Contains(expected),
    "NotContains" => actual == null || !actual.Contains(expected),
    "Regex" => actual != null && Regex.IsMatch(actual, expected),
    "LessThanOrEqual" => double.TryParse(actual, out var a1) && double.TryParse(expected, out var e1) && a1 <= e1,
    "GreaterThanOrEqual" => double.TryParse(actual, out var a2) && double.TryParse(expected, out var e2) && a2 >= e2,
    _ => false
  };
}
