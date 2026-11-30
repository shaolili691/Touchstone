using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

/// <summary>
/// 系统参数 › 界面设置（基线 pageConfig）：网站 Icon、登录 Logo、登录背景图、Slogan、网站名称、版权信息、平台 Logo、平台名称。
/// 文字存 SystemConf（ui.*），图片存 data/branding/{kind}.{ext}（SystemConf 记 "扩展名:版本"）。
/// 读取不需要登录（登录页要用）；保存需要 system.parameter:update。
/// 图片只接受 PNG / JPEG / GIF / WebP / ICO（按文件头校验，不接受 SVG：SVG 可带脚本），每张 ≤ 5 MB。
/// </summary>
[ApiController]
public class BrandingController : ControllerBase
{
  public static readonly string[] Kinds = { "icon", "loginLogo", "loginImage", "platformLogo" };
  private const string NameKey = "ui.platform_name", SloganKey = "ui.slogan", TitleKey = "ui.title", CopyrightKey = "ui.copyright";
  private const long MaxBytes = 5 * 1024 * 1024;
  public const int MaxName = 30, MaxSlogan = 100, MaxTitle = 50, MaxCopyright = 100;
  private static string KeyOf(string kind) => $"ui.image.{kind}";

  private readonly AppDbContext _db;
  private readonly PlatformAccess _access;
  private readonly IAuditLogService _audit;
  private readonly string _root;
  public BrandingController(AppDbContext db, PlatformAccess access, IAuditLogService audit, IWebHostEnvironment env, IConfiguration config)
  {
    _db = db; _access = access; _audit = audit;
    var configured = config["Storage:BrandingPath"];
    _root = Path.GetFullPath(string.IsNullOrWhiteSpace(configured) ? Path.Combine(env.ContentRootPath, "data", "branding") : configured);
  }

  private async Task<Dictionary<string, string>> ConfAsync() =>
    await _db.SystemConfigs.AsNoTracking().Where(c => c.Name.StartsWith("ui.")).ToDictionaryAsync(c => c.Name, c => c.Value);

  /// <summary>当前界面设置（匿名）：文字和图片地址（地址带版本号，替换后浏览器会重新取）。</summary>
  [AllowAnonymous]
  [HttpGet("api/v1/branding")]
  public async Task<IActionResult> Get()
  {
    var conf = await ConfAsync();
    string? Url(string kind) => conf.TryGetValue(KeyOf(kind), out var v) && v.Contains(':') ? $"/api/v1/branding/{kind}?v={v.Split(':')[1]}" : null;
    return Ok(new
    {
      platformName = conf.GetValueOrDefault(NameKey) ?? "", slogan = conf.GetValueOrDefault(SloganKey) ?? "", title = conf.GetValueOrDefault(TitleKey) ?? "",
      copyright = conf.GetValueOrDefault(CopyrightKey) ?? "",
      icon = Url("icon"), loginLogo = Url("loginLogo"), loginImage = Url("loginImage"), platformLogo = Url("platformLogo"),
    });
  }

  private static readonly Dictionary<string, string> Types = new()
  {
    ["png"] = "image/png", ["jpg"] = "image/jpeg", ["gif"] = "image/gif", ["webp"] = "image/webp", ["ico"] = "image/x-icon",
  };

  [AllowAnonymous]
  [HttpGet("api/v1/branding/{kind}")]
  public async Task<IActionResult> Image(string kind)
  {
    if (!Kinds.Contains(kind)) return NotFound();
    var v = await _db.SystemConfigs.AsNoTracking().Where(c => c.Name == KeyOf(kind)).Select(c => c.Value).FirstOrDefaultAsync();
    if (v == null || !v.Contains(':')) return NotFound();
    var ext = v.Split(':')[0];
    var path = Path.Combine(_root, $"{kind}.{ext}");
    if (!Types.ContainsKey(ext) || !System.IO.File.Exists(path)) return NotFound();
    Response.Headers["X-Content-Type-Options"] = "nosniff";
    Response.Headers["Cache-Control"] = "public, max-age=31536000, immutable"; // 地址里带版本号
    return PhysicalFile(path, Types[ext]);
  }

  /// <summary>按文件头判断图片类型；不是支持的图片返回 null。</summary>
  private static string? Sniff(byte[] b)
  {
    bool Starts(params byte[] sig) => b.Length >= sig.Length && sig.Select((x, i) => b[i] == x).All(x => x);
    if (Starts(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return "png";
    if (Starts(0xFF, 0xD8, 0xFF)) return "jpg";
    if (Starts(0x47, 0x49, 0x46, 0x38)) return "gif";
    if (b.Length >= 12 && Starts(0x52, 0x49, 0x46, 0x46) && b[8] == 0x57 && b[9] == 0x45 && b[10] == 0x42 && b[11] == 0x50) return "webp";
    if (Starts(0x00, 0x00, 0x01, 0x00)) return "ico";
    return null;
  }

  private async Task SetAsync(string name, string? value)
  {
    var row = await _db.SystemConfigs.FirstOrDefaultAsync(c => c.Name == name);
    if (string.IsNullOrEmpty(value)) { if (row != null) _db.SystemConfigs.Remove(row); return; }
    if (row == null) _db.SystemConfigs.Add(new SystemConf { Name = name, Value = value, Description = "Page settings (System parameter › Page settings)" });
    else row.Value = value;
  }

  /// <summary>
  /// 保存并应用（multipart）：platformName、slogan、title；图片字段名 = icon / loginLogo / loginImage / platformLogo；
  /// reset = 逗号分隔的图片种类（恢复默认图片）。
  /// </summary>
  [Authorize]
  [HttpPut("api/v1/system/branding")]
  [RequestSizeLimit(30 * 1024 * 1024)]
  public async Task<IActionResult> Save()
  {
    var needed = Permissions.Of("system.parameter", Permissions.Update);
    if (!await _access.HasSystemAsync(needed)) return ApiError.Denied(needed);
    if (!Request.HasFormContentType) return ApiError.BadRequest("branding.invalid", "Send the page settings as a form.");
    var form = await Request.ReadFormAsync();
    string Text(string key) => form[key].ToString().Trim();
    var name = Text("platformName"); var slogan = Text("slogan"); var title = Text("title"); var copyright = System.Text.RegularExpressions.Regex.Replace(Text("copyright"), @"^(©|\(c\))\s*", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase); // "©" is fixed in front; store only the text after it
    if (name.Length > MaxName) return ApiError.BadRequest("branding.nameTooLong", $"The platform name can have at most {MaxName} characters.");
    if (slogan.Length > MaxSlogan) return ApiError.BadRequest("branding.sloganTooLong", $"The slogan can have at most {MaxSlogan} characters.");
    if (title.Length > MaxTitle) return ApiError.BadRequest("branding.titleTooLong", $"The website name can have at most {MaxTitle} characters.");
    if (copyright.Length > MaxCopyright) return ApiError.BadRequest("branding.copyrightTooLong", $"The copyright text can have at most {MaxCopyright} characters.");

    // 先校验全部图片，再写盘
    var uploads = new List<(string Kind, string Ext, byte[] Bytes)>();
    foreach (var file in form.Files)
    {
      if (!Kinds.Contains(file.Name)) continue;
      if (file.Length > MaxBytes) return ApiError.BadRequest("branding.imageTooLarge", "An image can be at most 5 MB.");
      using var ms = new MemoryStream();
      await file.CopyToAsync(ms);
      var bytes = ms.ToArray();
      var ext = Sniff(bytes);
      if (ext == null) return ApiError.BadRequest("branding.imageInvalid", "Only PNG, JPG, GIF, WebP or ICO images are supported.");
      uploads.Add((file.Name, ext, bytes));
    }
    var resets = form["reset"].ToString().Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Where(Kinds.Contains).ToHashSet();

    Directory.CreateDirectory(_root);
    var version = DateTime.UtcNow.Ticks.ToString();
    foreach (var kind in resets.Where(k => uploads.All(u => u.Kind != k)))
    {
      foreach (var f in Directory.GetFiles(_root, $"{kind}.*")) System.IO.File.Delete(f);
      await SetAsync(KeyOf(kind), null);
    }
    foreach (var (kind, ext, bytes) in uploads)
    {
      foreach (var f in Directory.GetFiles(_root, $"{kind}.*")) System.IO.File.Delete(f);
      await System.IO.File.WriteAllBytesAsync(Path.Combine(_root, $"{kind}.{ext}"), bytes);
      await SetAsync(KeyOf(kind), $"{ext}:{version}");
    }
    await SetAsync(NameKey, name); await SetAsync(SloganKey, slogan); await SetAsync(TitleKey, title); await SetAsync(CopyrightKey, copyright);
    await _db.SaveChangesAsync();
    await _audit.LogCrudAsync("Update", "PageSettings", "SystemConf", null, null,
      new { platformName = name, slogan, title, copyright, images = uploads.Select(u => u.Kind), reset = resets }, "Updated page settings");
    return await Get();
  }
}
