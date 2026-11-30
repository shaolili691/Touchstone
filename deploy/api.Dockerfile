# Backend: ASP.NET Core (.NET 9). Build context = repository root
# (the API project references ../TestTools.Plugin.Abstractions).
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src
COPY TestTools.Plugin.Abstractions/TestTools.Plugin.Abstractions.csproj TestTools.Plugin.Abstractions/
COPY TestToolsApi/TestToolsApi.csproj TestToolsApi/
RUN dotnet restore TestToolsApi/TestToolsApi.csproj
COPY TestTools.Plugin.Abstractions/ TestTools.Plugin.Abstractions/
COPY TestToolsApi/ TestToolsApi/
RUN dotnet publish TestToolsApi/TestToolsApi.csproj -c Release -o /out --no-restore /p:UseAppHost=false \
 && rm -f /out/appsettings.Development.json

FROM mcr.microsoft.com/dotnet/aspnet:9.0
LABEL project=testtools
ENV ASPNETCORE_URLS=http://+:8080 \
    ASPNETCORE_ENVIRONMENT=Production \
    DOTNET_RUNNING_IN_CONTAINER=true
WORKDIR /app
COPY --from=build /out .
# Attachments, branding images and plugins live under /app/data (mounted as a volume)
RUN mkdir -p /app/data
EXPOSE 8080
ENTRYPOINT ["dotnet", "TestToolsApi.dll"]
