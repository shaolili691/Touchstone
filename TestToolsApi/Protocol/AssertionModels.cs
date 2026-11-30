public class AssertionRule
{
  public string Type { get; set; } = "StatusCode"; // StatusCode | Duration | BodyContains | BodyNotContains | Header | JsonPath
  public string? Path { get; set; }                // Header 名称 或 JsonPath 风格的点路径（如 user.items[0].id）
  public string Operator { get; set; } = "Equals";  // Equals | NotEquals | Contains | NotContains | Regex | LessThanOrEqual | GreaterThanOrEqual
  public string ExpectedValue { get; set; } = string.Empty;
}

public class ExtractRule
{
  public string VariableName { get; set; } = string.Empty;
  public string Source { get; set; } = "Body"; // Body | Header
  public string Path { get; set; } = string.Empty;
}

public class AssertionOutcome
{
  public string Type { get; set; } = string.Empty;
  public string? Path { get; set; }
  public bool Passed { get; set; }
  public string? ActualValue { get; set; }
  public string ExpectedValue { get; set; } = string.Empty;
  public string? Message { get; set; }
}
