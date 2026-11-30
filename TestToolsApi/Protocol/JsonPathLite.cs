using System.Text.Json;
using System.Text.RegularExpressions;

// 自实现的极简点路径取值器（支持 field.sub、field[0]、field[0].sub），
// 不是完整 JSONPath 规范的实现。断言/变量提取只需要这类简单路径，
// 因此这里没有引入额外的 JSONPath NuGet 依赖；若后续断言场景变复杂，再评估替换为正式的 JSONPath 库。
public static class JsonPathLite
{
  public static bool TryGetValue(string json, string path, out string? value)
  {
    value = null;
    if (string.IsNullOrWhiteSpace(json) || string.IsNullOrWhiteSpace(path)) return false;

    try
    {
      using var doc = JsonDocument.Parse(json);
      JsonElement current = doc.RootElement;

      foreach (var token in TokenizePath(path))
      {
        if (token.IsIndex)
        {
          if (current.ValueKind != JsonValueKind.Array || token.Index >= current.GetArrayLength()) return false;
          current = current[token.Index];
        }
        else
        {
          if (current.ValueKind != JsonValueKind.Object || !current.TryGetProperty(token.Name, out var next)) return false;
          current = next;
        }
      }

      value = current.ValueKind switch
      {
        JsonValueKind.String => current.GetString(),
        JsonValueKind.Null => null,
        JsonValueKind.Undefined => null,
        _ => current.GetRawText()
      };
      return true;
    }
    catch (JsonException)
    {
      return false;
    }
  }

  private readonly record struct PathToken(bool IsIndex, string Name, int Index);

  private static IEnumerable<PathToken> TokenizePath(string path)
  {
    foreach (var rawSegment in path.Split('.', StringSplitOptions.RemoveEmptyEntries))
    {
      var segment = rawSegment;
      var bracketIndex = segment.IndexOf('[');
      if (bracketIndex < 0)
      {
        yield return new PathToken(false, segment, 0);
        continue;
      }

      var name = segment[..bracketIndex];
      if (!string.IsNullOrEmpty(name)) yield return new PathToken(false, name, 0);

      var rest = segment[bracketIndex..];
      foreach (Match m in Regex.Matches(rest, @"\[(\d+)\]"))
      {
        yield return new PathToken(true, string.Empty, int.Parse(m.Groups[1].Value));
      }
    }
  }
}
