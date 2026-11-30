using System.Diagnostics;
using System.Net;
using System.Net.Sockets;

// DNS / DHCP 这类"报文型"协议的客户端：请求是强类型规格，响应同时保留原始字节与解码结果，
// 供两栏界面（左：发送的报文，右：收到的报文）、报告快照和断言使用。

public class MessageReply
{
  public string From { get; set; } = "";
  public string Hex { get; set; } = "";
  public int Size { get; set; }
  public object? Decoded { get; set; }
}

public class MessageExchangeResult
{
  public string Protocol { get; set; } = "";
  public bool Success { get; set; }
  public string? Error { get; set; }
  public long DurationMs { get; set; }
  /// <summary>一句话状态：DNS 为 RCODE，DHCP 为应答报文类型</summary>
  public string Summary { get; set; } = "";
  public string Transport { get; set; } = "";
  public string RequestHex { get; set; } = "";
  public object? RequestDecoded { get; set; }
  public List<MessageReply> Replies { get; set; } = new();
}

public class DnsMessageClient
{
  /// <summary>只编码不发送：用于"报文预览"。</summary>
  public MessageExchangeResult Preview(DnsRequestSpec s)
  {
    var bytes = DnsMessage.EncodeQuery(s, (ushort)(s.Id ?? 0));
    return new MessageExchangeResult
    {
      Protocol = "Dns", Success = true, Transport = s.Transport.ToLowerInvariant(),
      RequestHex = Convert.ToHexString(bytes), RequestDecoded = DnsMessage.Decode(bytes),
    };
  }

  public async Task<MessageExchangeResult> ExchangeAsync(DnsRequestSpec s, CancellationToken ct = default)
  {
    var id = (ushort)(s.Id ?? Random.Shared.Next(1, 65536));
    var query = DnsMessage.EncodeQuery(s, id);
    var result = new MessageExchangeResult
    {
      Protocol = "Dns", Transport = s.Transport.ToLowerInvariant(),
      RequestHex = Convert.ToHexString(query), RequestDecoded = DnsMessage.Decode(query),
    };
    var sw = Stopwatch.StartNew();
    try
    {
      var addr = (await Dns.GetHostAddressesAsync(s.Server, ct)).FirstOrDefault()
                 ?? throw new InvalidOperationException($"Cannot resolve DNS server '{s.Server}'");
      var ep = new IPEndPoint(addr, s.Port);
      using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
      cts.CancelAfter(s.TimeoutMs);

      byte[] reply;
      if (result.Transport == "tcp") reply = await TcpAsync(ep, query, cts.Token);
      else
      {
        reply = await UdpAsync(ep, query, id, cts.Token);
        if (DnsMessage.Decode(reply).Tc && s.FallbackToTcp)
        {
          result.Transport = "udp→tcp";
          reply = await TcpAsync(ep, query, cts.Token);
        }
      }
      var msg = DnsMessage.Decode(reply);
      result.Replies.Add(new MessageReply { From = ep.ToString(), Hex = Convert.ToHexString(reply), Size = reply.Length, Decoded = msg });
      result.Success = msg.Error == null;
      result.Error = msg.Error;
      result.Summary = msg.RcodeName;
    }
    catch (OperationCanceledException) when (!ct.IsCancellationRequested)
    {
      result.Error = $"Timed out after {s.TimeoutMs} ms";
    }
    catch (Exception ex) when (ex is not ArgumentException)
    {
      result.Error = ex.Message;
    }
    result.DurationMs = sw.ElapsedMilliseconds;
    return result;
  }

  static async Task<byte[]> UdpAsync(IPEndPoint ep, byte[] query, ushort id, CancellationToken ct)
  {
    using var udp = new UdpClient(ep.AddressFamily);
    udp.Connect(ep);
    await udp.SendAsync(query, ct);
    while (true)
    {
      var r = await udp.ReceiveAsync(ct);
      if (r.Buffer.Length >= 2 && ((r.Buffer[0] << 8) | r.Buffer[1]) == id) return r.Buffer; // 丢弃 ID 不符的包
    }
  }

  static async Task<byte[]> TcpAsync(IPEndPoint ep, byte[] query, CancellationToken ct)
  {
    using var tcp = new TcpClient(ep.AddressFamily);
    await tcp.ConnectAsync(ep, ct);
    var ns = tcp.GetStream();
    var framed = new byte[query.Length + 2];
    framed[0] = (byte)(query.Length >> 8); framed[1] = (byte)query.Length;
    Array.Copy(query, 0, framed, 2, query.Length);
    await ns.WriteAsync(framed, ct);
    var lenBuf = new byte[2];
    await ns.ReadExactlyAsync(lenBuf, ct);
    var len = (lenBuf[0] << 8) | lenBuf[1];
    var buf = new byte[len];
    await ns.ReadExactlyAsync(buf, ct);
    return buf;
  }
}

public class DhcpMessageClient
{
  static readonly HashSet<string> LeaseChanging = new(StringComparer.OrdinalIgnoreCase) { "Request", "Release", "Decline" };

  public MessageExchangeResult Preview(DhcpRequestSpec s)
  {
    var bytes = DhcpMessage.Encode(s, (uint)(s.Xid ?? 0));
    return new MessageExchangeResult
    {
      Protocol = "Dhcp", Success = true, Transport = "udp",
      RequestHex = Convert.ToHexString(bytes), RequestDecoded = DhcpMessage.Decode(bytes),
    };
  }

  public async Task<MessageExchangeResult> ExchangeAsync(DhcpRequestSpec s, CancellationToken ct = default)
  {
    if (LeaseChanging.Contains(s.MessageType) && !s.AllowLeaseChange)
      throw new InvalidOperationException($"DHCP {s.MessageType} changes lease state on the server; set AllowLeaseChange to confirm.");

    var xid = (uint)(s.Xid ?? Random.Shared.NextInt64(1, uint.MaxValue));
    var packet = DhcpMessage.Encode(s, xid);
    var result = new MessageExchangeResult
    {
      Protocol = "Dhcp", Transport = "udp",
      RequestHex = Convert.ToHexString(packet), RequestDecoded = DhcpMessage.Decode(packet),
    };
    var sw = Stopwatch.StartNew();
    try
    {
      var broadcast = string.IsNullOrWhiteSpace(s.Target);
      var target = new IPEndPoint(broadcast ? IPAddress.Broadcast : IPAddress.Parse(s.Target.Trim()), s.ServerPort);
      var local = string.IsNullOrWhiteSpace(s.LocalAddress) ? IPAddress.Any : IPAddress.Parse(s.LocalAddress.Trim());

      using var sock = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, System.Net.Sockets.ProtocolType.Udp);
      sock.EnableBroadcast = true;
      sock.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
      try { sock.Bind(new IPEndPoint(local, s.ClientPort)); }
      catch (SocketException ex)
      {
        result.Error = $"Cannot bind UDP {local}:{s.ClientPort} ({ex.Message}). DHCP needs the client port free and usually elevated privileges; " +
                       "stop other DHCP clients on this host or run with sufficient rights.";
        result.DurationMs = sw.ElapsedMilliseconds;
        return result;
      }

      await sock.SendToAsync(packet, SocketFlags.None, target, ct);

      var deadline = DateTime.UtcNow.AddMilliseconds(s.TimeoutMs);
      var buf = new byte[4096];
      while (true)
      {
        var remaining = deadline - DateTime.UtcNow;
        if (remaining <= TimeSpan.Zero) break;
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(remaining);
        try
        {
          var r = await sock.ReceiveFromAsync(buf, SocketFlags.None, new IPEndPoint(IPAddress.Any, 0), cts.Token);
          var data = buf.AsSpan(0, r.ReceivedBytes).ToArray();
          var msg = DhcpMessage.Decode(data);
          if (msg.Xid != xid || msg.Op != 2) continue; // 只收本次事务的应答
          result.Replies.Add(new MessageReply { From = r.RemoteEndPoint.ToString() ?? "", Hex = Convert.ToHexString(data), Size = data.Length, Decoded = msg });
          // 第一个应答到达后，只再等 CollectMs 以收集其他服务器的应答
          var cut = DateTime.UtcNow.AddMilliseconds(s.CollectMs);
          if (cut < deadline) deadline = cut;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { break; }
      }

      if (result.Replies.Count == 0) result.Error = $"No DHCP reply within {s.TimeoutMs} ms";
      else
      {
        result.Success = true;
        result.Summary = string.Join(", ", result.Replies.Select(x => ((DhcpMessage)x.Decoded!).MessageType));
      }
    }
    catch (Exception ex) when (ex is not InvalidOperationException && ex is not ArgumentException)
    {
      result.Error = ex.Message;
    }
    result.DurationMs = sw.ElapsedMilliseconds;
    return result;
  }
}
