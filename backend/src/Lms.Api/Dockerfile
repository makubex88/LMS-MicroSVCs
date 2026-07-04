FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
RUN dotnet restore src/Lms.Api/Lms.Api.csproj
RUN dotnet publish src/Lms.Api/Lms.Api.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS run
WORKDIR /app
COPY --from=build /app .
ENTRYPOINT ["dotnet", "Lms.Api.dll"]
