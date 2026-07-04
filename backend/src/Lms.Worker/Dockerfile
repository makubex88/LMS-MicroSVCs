FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY . .
RUN dotnet restore src/Lms.Worker/Lms.Worker.csproj
RUN dotnet publish src/Lms.Worker/Lms.Worker.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/runtime:10.0 AS run
WORKDIR /app
COPY --from=build /app .
ENTRYPOINT ["dotnet", "Lms.Worker.dll"]
