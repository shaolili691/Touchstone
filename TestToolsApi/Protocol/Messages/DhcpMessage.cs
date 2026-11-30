using System.Net;
using System.Text;

// DHCPv4 报文（RFC 2131 / 2132）的编解码。解码对畸形输入返回已解析的部分 + Error，不抛异常。

public class DhcpOptionSpec
{
  public int Code { get; set; }
  /// <summary>ip | ips | string | u8 | u16 | u32 | u8list | hex</summary>
  public string Format { get; set; } = "hex";
  public string Value { get; set; } = "";
}

public class DhcpRequestSpec
{
  /// <summary>Discover | Request | Inform | Release | Decline</summary>
  public string MessageType { get; set; } = "Discover";
  /// <summary>留空 = 广播 255.255.255.255；否则单播到该服务器</summary>
  public string Target { get; set; } = "";
  public int ServerPort { get; set; } = 67;
  /// <summary>本机绑定地址，留空 = 0.0.0.0</summary>
  public string LocalAddress { get; set; } = "";
  public int ClientPort { get; set; } = 68;
  public string ClientMac { get; set; } = "02:00:00:00:00:01";
  public long? Xid { get; set; }
  public bool BroadcastFlag { get; set; } = true;
  public string Ciaddr { get; set; } = "0.0.0.0";
  public string Giaddr { get; set; } = "0.0.0.0";
  public List<DhcpOptionSpec> Options { get; set; } = new();
  public int TimeoutMs { get; set; } = 5000;
  /// <summary>首个应答之后继续收集更多应答的时间（广播时可能有多台服务器应答）</summary>
  public int CollectMs { get; set; } = 500;
  /// <summary>Request / Release / Decline 会改变服务器租约状态，必须显式允许</summary>
  public bool AllowLeaseChange { get; set; }
}

public class DhcpOptionView
{
  public int Code { get; set; }
  public string Name { get; set; } = "";
  public string Value { get; set; } = "";
  public string Hex { get; set; } = "";
}

public class DhcpMessage
{
  public int Op { get; set; }
  public int Htype { get; set; }
  public int Hlen { get; set; }
  public int Hops { get; set; }
  public long Xid { get; set; }
  public int Secs { get; set; }
  public bool BroadcastFlag { get; set; }
  public string Ciaddr { get; set; } = "0.0.0.0";
  public string Yiaddr { get; set; } = "0.0.0.0";
  public string Siaddr { get; set; } = "0.0.0.0";
  public string Giaddr { get; set; } = "0.0.0.0";
  public string Chaddr { get; set; } = "";
  public string MessageType { get; set; } = "";
  public List<DhcpOptionView> Options { get; set; } = new();
  public string? Error { get; set; }

  static readonly Dictionary<string, int> TypeCodes = new(StringComparer.OrdinalIgnoreCase)
  {
    ["Discover"] = 1, ["Offer"] = 2, ["Request"] = 3, ["Decline"] = 4, ["Ack"] = 5, ["Nak"] = 6, ["Release"] = 7, ["Inform"] = 8,
  };
  static readonly Dictionary<int, string> TypeNames = TypeCodes.ToDictionary(kv => kv.Value, kv => kv.Key);

  // 选项名称与默认显示格式
  static readonly Dictionary<int, (string Name, string Fmt)> Known = new()
  {
    [1] = ("Subnet Mask", "ip"), [3] = ("Router", "ips"), [6] = ("DNS Servers", "ips"), [12] = ("Host Name", "string"),
    [15] = ("Domain Name", "string"), [28] = ("Broadcast Address", "ip"), [42] = ("NTP Servers", "ips"),
    [50] = ("Requested IP", "ip"), [51] = ("Lease Time (s)", "u32"), [53] = ("Message Type", "u8"),
    [54] = ("Server Identifier", "ip"), [55] = ("Parameter Request List", "u8list"), [58] = ("Renewal Time (s)", "u32"),
    [59] = ("Rebinding Time (s)", "u32"), [60] = ("Vendor Class", "string"), [61] = ("Client Identifier", "hex"),
    [82] = ("Relay Agent Information", "hex"),
  };

  public static int ParseMessageType(string t) =>
    TypeCodes.TryGetValue(t.Trim(), out var c) ? c : throw new ArgumentException($"Unknown DHCP message type: {t}");

  public static byte[] ParseMac(string mac)
  {
    var hex = new string(mac.Where(Uri.IsHexDigit).ToArray());
    if (hex.Length != 12) throw new ArgumentException($"Invalid MAC address: {mac}");
    return Convert.FromHexString(hex);
  }

  // ---------- 编码 ----------
  public static byte[] Encode(DhcpRequestSpec s, uint xid)
  {
    var type = ParseMessageType(s.MessageType);
    var mac = ParseMac(s.ClientMac);
    var b = new byte[240];
    b[0] = 1; b[1] = 1; b[2] = 6; b[3] = 0;
    WriteU32(b, 4, xid);
    b[10] = (byte)(s.BroadcastFlag ? 0x80 : 0);
    Array.Copy(ParseIp(s.Ciaddr).GetAddressBytes(), 0, b, 12, 4);
    Array.Copy(ParseIp(s.Giaddr).GetAddressBytes(), 0, b, 24, 4);
    Array.Copy(mac, 0, b, 28, 6);
    b[236] = 99; b[237] = 130; b[238] = 83; b[239] = 99;

    var opts = new MemoryStream();
    void Opt(int code, byte[] val)
    {
      if (val.Length > 255) throw new ArgumentException($"Option {code} too long");
      opts.WriteByte((byte)code); opts.WriteByte((byte)val.Length); opts.Write(val);
    }
    Opt(53, new[] { (byte)type });
    foreach (var o in s.Options.Where(o => o.Code != 53 && o.Code is > 0 and < 255))
      Opt(o.Code, EncodeOptionValue(o));
    opts.WriteByte(255);
    return b.Concat(opts.ToArray()).ToArray();
  }

  static byte[] EncodeOptionValue(DhcpOptionSpec o)
  {
    var v = o.Value.Trim();
    try
    {
      switch (o.Format.ToLowerInvariant())
      {
        case "ip": return ParseIp(v).GetAddressBytes();
        case "ips": return v.Split(new[] { ',', ' ' }, StringSplitOptions.RemoveEmptyEntries).SelectMany(x => ParseIp(x).GetAddressBytes()).ToArray();
        case "string": return Encoding.ASCII.GetBytes(o.Value);
        case "u8": return new[] { byte.Parse(v) };
        case "u16": { var n = ushort.Parse(v); return new[] { (byte)(n >> 8), (byte)n }; }
        case "u32": { var b = new byte[4]; WriteU32(b, 0, uint.Parse(v)); return b; }
        case "u8list": return v.Split(new[] { ',', ' ' }, StringSplitOptions.RemoveEmptyEntries).Select(byte.Parse).ToArray();
        case "hex": return Convert.FromHexString(new string(v.Where(Uri.IsHexDigit).ToArray()));
        default: throw new ArgumentException($"Unknown option format '{o.Format}'");
      }
    }
    catch (ArgumentException) { throw; }
    catch (Exception ex) { throw new ArgumentException($"Option {o.Code}: invalid value '{o.Value}' for format {o.Format} ({ex.Message})"); }
  }

  static IPAddress ParseIp(string s) =>
    IPAddress.TryParse(s.Trim(), out var ip) && ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork
      ? ip : throw new ArgumentException($"Invalid IPv4 address: {s}");

  static void WriteU32(byte[] b, int o, uint v) { b[o] = (byte)(v >> 24); b[o + 1] = (byte)(v >> 16); b[o + 2] = (byte)(v >> 8); b[o + 3] = (byte)v; }

  // ---------- 解码 ----------
  public static DhcpMessage Decode(byte[] d)
  {
    var m = new DhcpMessage();
    try
    {
      if (d.Length < 240) throw new FormatException($"Message too short ({d.Length} bytes, need at least 240)");
      m.Op = d[0]; m.Htype = d[1]; m.Hlen = d[2]; m.Hops = d[3];
      m.Xid = ((long)d[4] << 24) | ((long)d[5] << 16) | ((long)d[6] << 8) | d[7];
      m.Secs = (d[8] << 8) | d[9];
      m.BroadcastFlag = (d[10] & 0x80) != 0;
      m.Ciaddr = new IPAddress(d.AsSpan(12, 4)).ToString();
      m.Yiaddr = new IPAddress(d.AsSpan(16, 4)).ToString();
      m.Siaddr = new IPAddress(d.AsSpan(20, 4)).ToString();
      m.Giaddr = new IPAddress(d.AsSpan(24, 4)).ToString();
      var hl = Math.Min(m.Hlen, 16);
      m.Chaddr = string.Join(":", d.Skip(28).Take(hl).Select(x => x.ToString("x2")));
      if (!(d[236] == 99 && d[237] == 130 && d[238] == 83 && d[239] == 99)) throw new FormatException("Missing DHCP magic cookie");
      int p = 240;
      while (p < d.Length)
      {
        int code = d[p++];
        if (code == 0) continue;
        if (code == 255) break;
        if (p >= d.Length) throw new FormatException("Truncated option header");
        int len = d[p++];
        if (p + len > d.Length) throw new FormatException($"Option {code} runs past end of message");
        var val = d.AsSpan(p, len).ToArray();
        p += len;
        var view = new DhcpOptionView { Code = code, Hex = Convert.ToHexString(val) };
        if (Known.TryGetValue(code, out var k)) { view.Name = k.Name; view.Value = Format(val, k.Fmt); } else { view.Name = $"Option {code}"; view.Value = view.Hex; }
        if (code == 53 && val.Length == 1) { m.MessageType = TypeNames.TryGetValue(val[0], out var tn) ? tn : $"Type{val[0]}"; view.Value = m.MessageType; }
        m.Options.Add(view);
      }
    }
    catch (Exception ex) { m.Error = ex.Message; }
    return m;
  }

  static string Format(byte[] v, string fmt)
  {
    try
    {
      switch (fmt)
      {
        case "ip": return v.Length == 4 ? new IPAddress(v).ToString() : Convert.ToHexString(v);
        case "ips": return v.Length % 4 == 0 && v.Length > 0 ? string.Join(", ", Enumerable.Range(0, v.Length / 4).Select(i => new IPAddress(v.AsSpan(i * 4, 4)).ToString())) : Convert.ToHexString(v);
        case "string": return Encoding.ASCII.GetString(v);
        case "u8": return v.Length == 1 ? v[0].ToString() : Convert.ToHexString(v);
        case "u32": return v.Length == 4 ? (((long)v[0] << 24) | ((long)v[1] << 16) | ((long)v[2] << 8) | v[3]).ToString() : Convert.ToHexString(v);
        case "u8list": return string.Join(", ", v.Select(x => x.ToString()));
        default: return Convert.ToHexString(v);
      }
    }
    catch { return Convert.ToHexString(v); }
  }
}
