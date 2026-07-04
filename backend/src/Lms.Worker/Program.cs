using Lms.Worker.Consumers;
using MassTransit;

var builder = Host.CreateApplicationBuilder(args);
var cfg = builder.Configuration;

builder.Services.AddMassTransit(x =>
{
    x.AddConsumer<NotificationConsumer>();
    x.AddConsumer<ContentProcessingConsumer>();
    x.UsingRabbitMq((ctx, c) =>
    {
        c.Host(cfg["RABBITMQ:HOST"] ?? "rabbitmq", h =>
        {
            h.Username(cfg["RABBITMQ:USER"] ?? "guest");
            h.Password(cfg["RABBITMQ:PASS"] ?? "guest");
        });
        c.ConfigureEndpoints(ctx);
    });
});

builder.Build().Run();
