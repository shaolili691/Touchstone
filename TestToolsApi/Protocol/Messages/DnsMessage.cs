using System.Net;
using System.Text;

// DNS 报文（RFC 1035 / 3596 / 6891）的最小编解码。解码遇到畸形输入时返回已解析的部分 + Error，不抛异常。

public class DnsRequestSpec
{
  public string Server { get; set; } = "8.8.8.8";
  public int Port { get; set; } = 53;
  /// <summary>udp | tcp</summary>
  public string Transport { get; set; } = "udp";
  public string Name { get; set; } = "example.com";
  public string Type { get; set; } = "A";
  public string Class { get; set; } = "IN";
  public bool Rd { get; set; } = true;
  public bool Edns { get; set; }
  public bool Dnssec { get; set; }
  /// <summary>固定事务 ID；为空则随机</summary>
  public int? Id { get; set; }
  public int TimeoutMs { get; set; } = 5000;
  /// <summary>UDP 响应被截断(TC)时自动改用 TCP 重试</summary>
  public bool FallbackToTcp { get; set; } = true;
}

public class DnsQuestion
{
  public string Name { get; set; } = "";
  public string Type { get; set; } = "";
  public string Class { get; set; } = "";
}

public class DnsRecord
{
  public string Name { get; set; } = "";
  public string Type { get; set; } = "";
  public string Class { get; set; } = "";
  public long Ttl { get; set; }
  public string Data { get; set; } = "";
}

public class DnsMessage
{
  public int Id { get; set; }
  public bool Qr { get; set; }
  public int Opcode { get; set; }
  public bool Aa { get; set; }
  public bool Tc { get; set; }
  public bool Rd { get; set; }
  public bool Ra { get; set; }
  public bool Ad { get; set; }
  public bool Cd { get; set; }
  public int Rcode { get; set; }
  public string RcodeName => RcodeNames.TryGetValue(Rcode, out var n) ? n : Rcode.ToString();
  public List<DnsQuestion> Questions { get; set; } = new();
  public List<DnsRecord> Answers { get; set; } = new();
  public List<DnsRecord> Authority { get; set; } = new();
  public List<DnsRecord> Additional { get; set; } = new();
  /// <summary>解码失败原因；非空表示报文只被解析了一部分</summary>
  public string? Error { get; set; }

  public static readonly Dictionary<int, string> TypeCodes = new()
  {
    [1] = "A", [2] = "NS", [5] = "CNAME", [6] = "SOA", [12] = "PTR", [15] = "MX", [16] = "TXT",
    [28] = "AAAA", [33] = "SRV", [41] = "OPT", [43] = "DS", [46] = "RRSIG", [48] = "DNSKEY", [255] = "ANY",
    [257] = "CAA", [64] = "SVCB", [65] = "HTTPS",
  };
  static readonly Dictionary<string, int> TypeByName = TypeCodes.ToDictionary(kv => kv.Value, kv => kv.Key, StringComparer.OrdinalIgnoreCase);
  static readonly Dictionary<int, string> ClassCodes = new() { [1] = "IN", [3] = "CH", [4] = "HS", [255] = "ANY" };
  static readonly Dictionary<int, string> RcodeNames = new()
  {
    [0] = "NOERROR", [1] = "FORMERR", [2] = "SERVFAIL", [3] = "NXDOMAIN", [4] = "NOTIMP", [5] = "REFUSED",
  };

  public static int ParseType(string t)
  {
    var s = t.Trim();
    if (TypeByName.TryGetValue(s, out var c)) return c;
    if (s.StartsWith("TYPE", StringComparison.OrdinalIgnoreCase) && int.TryParse(s[4..], out var n) && n is >= 0 and <= 65535) return n;
    throw new ArgumentException($"Unknown DNS record type: {t}");
  }

  static int ParseClass(string c) => c.Trim().ToUpperInvariant() switch
  {
    "IN" => 1, "CH" => 3, "HS" => 4, "ANY" => 255, _ => throw new ArgumentException($"Unknown DNS class: {c}")
  };

  // ---------- 编码 ----------
  public static byte[] EncodeQuery(DnsRequestSpec s, ushort id)
  {
    if (string.IsNullOrWhiteSpace(s.Name)) throw new ArgumentException("Query name is required");
    var ms = new MemoryStream();
    void U16(int v) { ms.WriteByte((byte)(v >> 8)); ms.WriteByte((byte)v); }
    U16(id);
    U16(s.Rd ? 0x0100 : 0);
    U16(1); U16(0); U16(0); U16(s.Edns ? 1 : 0);
    WriteName(ms, s.Name);
    U16(ParseType(s.Type));
    U16(ParseClass(s.Class));
    if (s.Edns)
    {
      ms.WriteByte(0);                          // root name
      U16(41);                                  // OPT
      U16(1232);                                // UDP payload size
      ms.WriteByte(0); ms.WriteByte(0);         // ext rcode, version
      U16(s.Dnssec ? 0x8000 : 0);               // DO bit
      U16(0);                                   // rdlen
    }
    return ms.ToArray();
  }

  static void WriteName(Stream ms, string name)
  {
    name = name.Trim().TrimEnd('.');
    if (name.Length > 0)
    {
      foreach (var label in name.Split('.'))
      {
        var b = Encoding.ASCII.GetBytes(label);
        if (b.Length == 0 || b.Length > 63) throw new ArgumentException($"Invalid DNS label: '{label}'");
        ms.WriteByte((byte)b.Length);
        ms.Write(b);
      }
    }
    ms.WriteByte(0);
  }

  // ---------- 解码 ----------
  public static DnsMessage Decode(byte[] d)
  {
    var m = new DnsMessage();
    try
    {
      if (d.Length < 12) throw new FormatException("Message shorter than 12-byte header");
      m.Id = (d[0] << 8) | d[1];
      int flags = (d[2] << 8) | d[3];
      m.Qr = (flags & 0x8000) != 0; m.Opcode = (flags >> 11) & 0xF;
      m.Aa = (flags & 0x0400) != 0; m.Tc = (flags & 0x0200) != 0; m.Rd = (flags & 0x0100) != 0;
      m.Ra = (flags & 0x0080) != 0; m.Ad = (flags & 0x0020) != 0; m.Cd = (flags & 0x0010) != 0;
      m.Rcode = flags & 0xF;
      int qd = (d[4] << 8) | d[5], an = (d[6] << 8) | d[7], ns = (d[8] << 8) | d[9], ar = (d[10] << 8) | d[11];
      int p = 12;
      for (int i = 0; i < qd; i++)
      {
        var name = ReadName(d, ref p);
        Need(d, p, 4);
        m.Questions.Add(new DnsQuestion { Name = name, Type = TypeName((d[p] << 8) | d[p + 1]), Class = ClassName((d[p + 2] << 8) | d[p + 3]) });
        p += 4;
      }
      ReadRecords(d, ref p, an, m.Answers);
      ReadRecords(d, ref p, ns, m.Authority);
      ReadRecords(d, ref p, ar, m.Additional);
    }
    catch (Exception ex) { m.Error = ex.Message; }
    return m;
  }

  static void ReadRecords(byte[] d, ref int p, int count, List<DnsRecord> into)
  {
    for (int i = 0; i < count; i++)
    {
      var name = ReadName(d, ref p);
      Need(d, p, 10);
      int type = (d[p] << 8) | d[p + 1];
      int cls = (d[p + 2] << 8) | d[p + 3];
      long ttl = ((long)d[p + 4] << 24) | ((long)d[p + 5] << 16) | ((long)d[p + 6] << 8) | d[p + 7];
      int rdlen = (d[p + 8] << 8) | d[p + 9];
      p += 10;
      Need(d, p, rdlen);
      var rec = new DnsRecord { Name = name, Type = TypeName(type), Class = type == 41 ? $"UDP {cls}" : ClassName(cls), Ttl = ttl };
      try { rec.Data = RData(d, p, rdlen, type); }
      catch (Exception ex) { rec.Data = $"(undecodable: {ex.Message}) " + Convert.ToHexString(d, p, rdlen); }
      into.Add(rec);
      p += rdlen;
    }
  }

  static string RData(byte[] d, int p, int len, int type)
  {
    int end = p + len;
    switch (type)
    {
      case 1 when len == 4: return new IPAddress(d.AsSpan(p, 4)).ToString();
      case 28 when len == 16: return new IPAddress(d.AsSpan(p, 16)).ToString();
      case 2: case 5: case 12: { var q = p; return ReadName(d, ref q); }
      case 15: { var q = p + 2; return $"{(d[p] << 8) | d[p + 1]} {ReadName(d, ref q)}"; }
      case 33:
      {
        var q = p + 6;
        return $"{(d[p] << 8) | d[p + 1]} {(d[p + 2] << 8) | d[p + 3]} {(d[p + 4] << 8) | d[p + 5]} {ReadName(d, ref q)}";
      }
      case 16:
      {
        var parts = new List<string>(); var q = p;
        while (q < end) { int l = d[q++]; Need(d, q, l); parts.Add("\"" + Encoding.UTF8.GetString(d, q, l) + "\""); q += l; }
        return string.Join(" ", parts);
      }
      case 6:
      {
        var q = p; var mname = ReadName(d, ref q); var rname = ReadName(d, ref q); Need(d, q, 20);
        long U32(int o) => ((long)d[o] << 24) | ((long)d[o + 1] << 16) | ((long)d[o + 2] << 8) | d[o + 3];
        return $"{mname} {rname} {U32(q)} {U32(q + 4)} {U32(q + 8)} {U32(q + 12)} {U32(q + 16)}";
      }
      default: return Convert.ToHexString(d, p, len);
    }
  }

  static string ReadName(byte[] d, ref int p)
  {
    var sb = new StringBuilder();
    int pos = p; bool jumped = false; int hops = 0;
    while (true)
    {
      Need(d, pos, 1);
      int len = d[pos];
      if (len == 0) { pos++; break; }
      if ((len & 0xC0) == 0xC0)
      {
        Need(d, pos, 2);
        int ptr = ((len & 0x3F) << 8) | d[pos + 1];
        if (!jumped) { p = pos + 2; jumped = true; }
        if (++hops > 32 || ptr >= d.Length) throw new FormatException("Bad name compression pointer");
        pos = ptr; continue;
      }
      if ((len & 0xC0) != 0) throw new FormatException("Unsupported label type");
      pos++; Need(d, pos, len);
      sb.Append(Encoding.ASCII.GetString(d, pos, len)).Append('.');
      pos += len;
    }
    if (!jumped) p = pos;
    return sb.Length == 0 ? "." : sb.ToString();
  }

  static void Need(byte[] d, int p, int n) { if (p < 0 || n < 0 || p + n > d.Length) throw new FormatException("Unexpected end of message"); }
  static string TypeName(int t) => TypeCodes.TryGetValue(t, out var n) ? n : $"TYPE{t}";
  static string ClassName(int c) => ClassCodes.TryGetValue(c, out var n) ? n : $"CLASS{c}";
}
