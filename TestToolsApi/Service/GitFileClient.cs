using System.Net.Http.Headers;
using System.Text.Json;

/// <summary>
/// 文件存储库（GitHub / Gitee / GitLab）的只读访问：测试连接、按分支 + 路径取文件内容与最新提交。
/// 仓库地址形如 https://github.com/owner/repo(.git)、https://gitee.com/owner/repo、https://gitlab.example.com/group/project。
/// </summary>
public class GitFileClient
{
  private readonly IHttpClientFactory _factory;
  public GitFileClient(IHttpClientFactory factory) { _factory = factory; }

  public record GitFile(byte[] Content, string? CommitId, string FileName);

  private static (string scheme, string host, string path) Parse(string url)
  {
    if (!Uri.TryCreate(url.Trim(), UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http")) throw new ArgumentException("The repository URL is invalid.");
    var path = u.AbsolutePath.Trim('/');
    if (path.EndsWith(".git", StringComparison.OrdinalIgnoreCase)) path = path[..^4];
    if (path.Split('/').Length < 2) throw new ArgumentException("The repository URL must include the owner and the repository name.");
    return (u.Scheme, u.IsDefaultPort ? u.Host : $"{u.Host}:{u.Port}", path);
  }

  private HttpClient Client(string platform, string? token)
  {
    var c = _factory.CreateClient("git");
    c.Timeout = TimeSpan.FromSeconds(20);
    c.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("TestTools", "1.0"));
    if (!string.IsNullOrWhiteSpace(token))
    {
      if (platform == "GITHUB") c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("token", token.Trim());
      else if (platform == "GITLAB") c.DefaultRequestHeaders.Add("PRIVATE-TOKEN", token.Trim());
    }
    return c;
  }

  private static string RepoApi(string platform, (string scheme, string host, string path) r) => platform switch
  {
    "GITHUB" => $"https://api.github.com/repos/{r.path}",
    "GITEE" => $"https://gitee.com/api/v5/repos/{r.path}",
    "GITLAB" => $"{r.scheme}://{r.host}/api/v4/projects/{Uri.EscapeDataString(r.path)}",
    _ => throw new ArgumentException("Unsupported platform."),
  };

  private static string WithToken(string platform, string url, string? token) =>
    platform == "GITEE" && !string.IsNullOrWhiteSpace(token) ? $"{url}{(url.Contains('?') ? '&' : '?')}access_token={Uri.EscapeDataString(token.Trim())}" : url;

  /// <summary>测试连接：能读到仓库信息即成功。</summary>
  public async Task TestAsync(string platform, string url, string? token, CancellationToken ct)
  {
    var r = Parse(url);
    using var c = Client(platform, token);
    using var resp = await c.GetAsync(WithToken(platform, RepoApi(platform, r), token), ct);
    if (!resp.IsSuccessStatusCode) throw new InvalidOperationException($"The repository responded {(int)resp.StatusCode} {resp.ReasonPhrase}.");
  }

  /// <summary>取某分支上的一个文件（内容与该文件的最新提交）。</summary>
  public async Task<GitFile> GetFileAsync(string platform, string url, string? token, string branch, string filePath, CancellationToken ct)
  {
    var r = Parse(url);
    filePath = filePath.Trim().TrimStart('/');
    if (filePath.Length == 0) throw new ArgumentException("The file path is required.");
    using var c = Client(platform, token);
    string api = platform switch
    {
      "GITLAB" => $"{RepoApi(platform, r)}/repository/files/{Uri.EscapeDataString(filePath)}?ref={Uri.EscapeDataString(branch)}",
      _ => $"{RepoApi(platform, r)}/contents/{string.Join('/', filePath.Split('/').Select(Uri.EscapeDataString))}?ref={Uri.EscapeDataString(branch)}",
    };
    using var resp = await c.GetAsync(WithToken(platform, api, token), ct);
    if (!resp.IsSuccessStatusCode) throw new InvalidOperationException($"The file could not be read: {(int)resp.StatusCode} {resp.ReasonPhrase}.");
    using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
    var root = doc.RootElement;
    if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("content", out var content)) throw new InvalidOperationException("The path is not a file.");
    var bytes = Convert.FromBase64String((content.GetString() ?? "").Replace("\n", "").Replace("\r", ""));
    var commit = root.TryGetProperty("last_commit_id", out var lc) ? lc.GetString() : root.TryGetProperty("sha", out var sha) ? sha.GetString() : null;
    return new GitFile(bytes, commit, Path.GetFileName(filePath));
  }
}
