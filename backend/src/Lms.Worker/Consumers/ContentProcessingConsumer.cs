using Azure.Storage.Blobs;
using Lms.Contracts;
using MassTransit;

namespace Lms.Worker.Consumers;

// ContentUploaded -> read the blob from Azurite, "process" it, then tell Lms.Api it's ready.
public class ContentProcessingConsumer(ILogger<ContentProcessingConsumer> log)
    : IConsumer<ContentUploaded>
{
    public async Task Consume(ConsumeContext<ContentUploaded> ctx)
    {
        var blob = new BlobClient(new Uri(ctx.Message.BlobUri),
            new Azure.Storage.StorageSharedKeyCredential("devstoreaccount1",
                "Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw=="));
        var props = await blob.GetPropertiesAsync();
        log.LogInformation("Processed content for lesson {Lesson}: {Bytes} bytes -> mark Ready",
            ctx.Message.LessonId, props.Value.ContentLength);

        // Each service owns its own DB, so hand the state change back to Lms.Api via an event.
        await ctx.Publish(new LessonContentProcessed(ctx.Message.LessonId));
    }
}
