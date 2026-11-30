using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;

/// <summary>系统参数里与基线对齐的几项（SystemConf 键）：站点地址、文件大小限制、数据清理。</summary>
public static class SystemSettingKeys
{
  public const string SiteUrl = "base.url", FileSizeLimit = "upload.max_mb", LogKeep = "cleanup.log_keep", HistoryCount = "cleanup.history_count";
  public const int DefaultFileSizeMb = 50, MaxFileSizeMb = 1024, DefaultHistoryCount = 10, MaxHistoryCount = 100000;
  public const string DefaultLogKeep = "6M";

  public static readonly (string Name, string Value, string Description)[] Defaults =
  {
    (SiteUrl, "", "Current site URL, used for links in mails (e.g. https://testtools.example.com)"),
    (FileSizeLimit, DefaultFileSizeMb.ToString(), "Maximum size of an uploaded file, in MB (0 - 1024; 0 = only the hard limit of 1024 MB)"),
    (LogKeep, DefaultLogKeep, "How long operation logs are kept: number + unit D (days), M (months) or Y (years)"),
    (HistoryCount, DefaultHistoryCount.ToString(), "How many change-history records are kept per resource"),
  };

  /// <summary>校验已知键的值；返回错误信息或 null。</summary>
  public static string? Validate(string name, string? value)
  {
    value = value?.Trim() ?? "";
    return name switch
    {
      SiteUrl => value.Length == 0 || Regex.IsMatch(value, @"^https?://[^\s]+$") ? null : "The site URL must start with http:// or https://.",
      FileSizeLimit => int.TryParse(value, out var mb) && mb is >= 0 and <= MaxFileSizeMb ? null : $"The file size limit must be 0 - {MaxFileSizeMb} MB.",
      LogKeep => Regex.IsMatch(value, @"^[1-9]\d{0,3}[DMY]$") ? null : "The retention time must be a number with D, M or Y.",
      HistoryCount => int.TryParse(value, out var n) && n is >= 0 and <= MaxHistoryCount ? null : $"The reserved quantity must be 0 - {MaxHistoryCount}.",
      _ => null,
    };
  }
}

public static class SystemSettings
{
  public static async Task<string?> GetAsync(AppDbContext db, string name, CancellationToken ct = default) =>
    await db.SystemConfigs.AsNoTracking().Where(c => c.Name == name).Select(c => c.Value).FirstOrDefaultAsync(ct);

  /// <summary>上传文件的大小上限（字节）。0 表示只受 1024 MB 的硬上限约束。</summary>
  public static async Task<long> FileSizeLimitBytesAsync(AppDbContext db, CancellationToken ct = default)
  {
    var mb = int.TryParse(await GetAsync(db, SystemSettingKeys.FileSizeLimit, ct), out var v) && v >= 0 ? v : SystemSettingKeys.DefaultFileSizeMb;
    return (mb == 0 ? SystemSettingKeys.MaxFileSizeMb : Math.Min(mb, SystemSettingKeys.MaxFileSizeMb)) * 1024L * 1024L;
  }

  public static async Task<string?> SiteUrlAsync(AppDbContext db, CancellationToken ct = default) =>
    (await GetAsync(db, SystemSettingKeys.SiteUrl, ct))?.Trim().TrimEnd('/') is { Length: > 0 } url ? url : null;

  /// <summary>"6M" → 现在往前 6 个月的时刻。</summary>
  public static DateTime CutoffOf(string? keep, DateTime now)
  {
    var m = Regex.Match(keep ?? "", @"^(\d+)([DMY])$");
    if (!m.Success) m = Regex.Match(SystemSettingKeys.DefaultLogKeep, @"^(\d+)([DMY])$");
    var n = int.Parse(m.Groups[1].Value);
    return m.Groups[2].Value switch { "D" => now.AddDays(-n), "Y" => now.AddYears(-n), _ => now.AddMonths(-n) };
  }
}
