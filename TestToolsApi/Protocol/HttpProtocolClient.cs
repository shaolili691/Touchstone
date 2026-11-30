using System.Text;

// System.Net.Http.HttpClient 实现，覆盖 HTTP 与 HTTPS（TLS 校验策略由 SkipTlsVerify 控制）。
public class HttpProtocolClient : IProtocolClient
{
  public ProtocolType Type => ProtocolType.Http;

  public async Task<ProbeResult> SendAsync(ProbeRequest request, CancellationToken ct = default)
  {
    var result = new ProbeResult();
    var sw = System.Diagnostics.Stopwatch.StartNew();

    try
    {
      using var handler = new HttpClientHandler();
      if (request.SkipTlsVerify)
      {
        handler.ServerCertificateCustomValidationCallback = (_, _, _, _) => true;
      }

      using var client = new HttpClient(handler)
      {
        Timeout = TimeSpan.FromMilliseconds(request.TimeoutMs > 0 ? request.TimeoutMs : 5000)
      };

      var uriBuilder = new UriBuilder(request.Url);
      if (request.QueryParams.Count > 0)
      {
        var query = System.Web.HttpUtility.ParseQueryString(uriBuilder.Query);
        foreach (var kv in request.QueryParams) query[kv.Key] = kv.Value;
        uriBuilder.Query = query.ToString();
      }

      var method = new HttpMethod(string.IsNullOrWhiteSpace(request.Method) ? "GET" : request.Method.ToUpperInvariant());
      using var httpRequest = new HttpRequestMessage(method, uriBuilder.Uri);

      foreach (var kv in request.Headers)
      {
        httpRequest.Headers.TryAddWithoutValidation(kv.Key, kv.Value);
      }

      ApplyAuth(httpRequest, request);

      if (string.Equals(request.BodyType, "form-data", StringComparison.OrdinalIgnoreCase) && request.FormData.Count > 0 && method != HttpMethod.Get && method != HttpMethod.Head)
      {
        var multipart = new MultipartFormDataContent();
        foreach (var kv in request.FormData) multipart.Add(new StringContent(kv.Value, Encoding.UTF8), kv.Key);
        httpRequest.Content = multipart;
      }
      else if (!string.IsNullOrEmpty(request.Body) && method != HttpMethod.Get && method != HttpMethod.Head)
      {
        var contentType = request.BodyType?.ToLowerInvariant() switch
        {
          "json" => "application/json",
          "xml" => "application/xml",
          "form" => "application/x-www-form-urlencoded",
          _ => "text/plain"
        };
        httpRequest.Content = new StringContent(request.Body, Encoding.UTF8, contentType);
      }

      using var response = await client.SendAsync(httpRequest, ct);
      result.Success = true;
      result.StatusCode = (int)response.StatusCode;

      foreach (var h in response.Headers)
      {
        result.Headers[h.Key] = string.Join(", ", h.Value);
      }
      foreach (var h in response.Content.Headers)
      {
        result.Headers[h.Key] = string.Join(", ", h.Value);
      }

      result.Body = await response.Content.ReadAsStringAsync(ct);
    }
    catch (Exception ex)
    {
      result.Success = false;
      result.ErrorMessage = ex.Message;
    }
    finally
    {
      sw.Stop();
      result.DurationMs = sw.ElapsedMilliseconds;
    }

    return result;
  }

  private static void ApplyAuth(HttpRequestMessage httpRequest, ProbeRequest request)
  {
    switch (request.AuthType)
    {
      case AuthType.Bearer:
        if (!string.IsNullOrEmpty(request.AuthValue))
          httpRequest.Headers.TryAddWithoutValidation("Authorization", $"Bearer {request.AuthValue}");
        break;

      case AuthType.Basic:
        if (!string.IsNullOrEmpty(request.AuthValue))
        {
          var bytes = Encoding.UTF8.GetBytes(request.AuthValue);
          httpRequest.Headers.TryAddWithoutValidation("Authorization", $"Basic {Convert.ToBase64String(bytes)}");
        }
        break;

      case AuthType.ApiKey:
        if (!string.IsNullOrEmpty(request.AuthValue))
        {
          var headerName = string.IsNullOrWhiteSpace(request.AuthKeyName) ? "X-API-Key" : request.AuthKeyName;
          httpRequest.Headers.TryAddWithoutValidation(headerName, request.AuthValue);
        }
        break;
    }
  }
}
