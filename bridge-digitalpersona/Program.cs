using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using BioCheck.BiometricBridge.Services;

var builder = WebApplication.CreateBuilder(args);

var allowedOrigins = (Environment.GetEnvironmentVariable("BRIDGE_CORS_ORIGINS")
    ?? "http://localhost:5173,http://127.0.0.1:5173")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy
            .WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

builder.Services.AddSingleton<DigitalPersonaManager>();

var port = Environment.GetEnvironmentVariable("BRIDGE_PORT") ?? "4150";
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");

var app = builder.Build();
app.UseCors();
app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(20),
});

var jsonOptions = new JsonSerializerOptions
{
    PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
};

var sockets = new ConcurrentDictionary<Guid, ClienteWebSocket>();
var manager = app.Services.GetRequiredService<DigitalPersonaManager>();

async Task BroadcastAsync(string eventType, object data)
{
    var envelope = JsonSerializer.Serialize(new
    {
        type = eventType,
        timestamp = DateTimeOffset.UtcNow.ToString("O"),
        data,
    }, jsonOptions);

    var bytes = Encoding.UTF8.GetBytes(envelope);
    Console.WriteLine($"[WS] Broadcast '{eventType}' -> {sockets.Count} cliente(s)");

    foreach (var pair in sockets)
    {
        var cliente = pair.Value;
        if (!await cliente.EnviarAsync(bytes))
        {
            sockets.TryRemove(pair.Key, out _);
            cliente.Dispose();
        }
    }
}

manager.OnEvento += (tipo, payload) =>
{
    _ = Task.Run(() => BroadcastAsync(tipo, payload));
};

// WebSocket en tiempo real para eventos del lector DigitalPersona U.are.U 4500
app.Map("/ws", async (HttpContext context) =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    using var ws = await context.WebSockets.AcceptWebSocketAsync();
    var socketId = Guid.NewGuid();
    var cliente = new ClienteWebSocket(ws);
    sockets[socketId] = cliente;
    Console.WriteLine($"[WS] Cliente conectado ({socketId.ToString()[..8]}). Total: {sockets.Count}");

    // Enviar estado inicial del lector inmediatamente al conectarse
    var estadoInicial = manager.ObtenerEstadoActual();
    var initJson = JsonSerializer.Serialize(new
    {
        type = "bridge_state",
        timestamp = DateTimeOffset.UtcNow.ToString("O"),
        data = estadoInicial,
    }, jsonOptions);
    await cliente.EnviarAsync(Encoding.UTF8.GetBytes(initJson));

    var buffer = new byte[1024];
    try
    {
        while (ws.State == WebSocketState.Open)
        {
            var result = await ws.ReceiveAsync(buffer, CancellationToken.None);
            if (result.MessageType == WebSocketMessageType.Close)
            {
                break;
            }
        }
    }
    catch
    {
        // Desconexión normal del navegador
    }
    finally
    {
        if (sockets.TryRemove(socketId, out var removido))
        {
            removido.Dispose();
        }
        Console.WriteLine($"[WS] Cliente desconectado ({socketId.ToString()[..8]}). Total: {sockets.Count}");
        if (ws.State == WebSocketState.Open || ws.State == WebSocketState.CloseReceived)
        {
            try
            {
                await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "Cerrado", CancellationToken.None);
            }
            catch
            {
                // Ignorar
            }
        }
    }
});

// Endpoints HTTP REST locales
app.MapGet("/api/biometrico/estado", () => Results.Ok(manager.ObtenerEstadoActual()));

app.MapPost("/api/biometrico/enrolar/iniciar", () =>
{
    var (ok, mensaje, detalle) = manager.IniciarEnrolamiento();
    if (!ok)
    {
        return Results.Json(new { ok = false, error = mensaje }, statusCode: StatusCodes.Status503ServiceUnavailable);
    }
    return Results.Ok(new { ok = true, message = mensaje, data = detalle });
});

app.MapPost("/api/biometrico/enrolar/detener", () =>
{
    manager.DetenerCaptura();
    return Results.Ok(new { ok = true, message = "Captura de enrolamiento detenida." });
});

app.MapPost("/api/biometrico/verificar/iniciar", () =>
{
    var (ok, mensaje, detalle) = manager.IniciarVerificacion();
    if (!ok)
    {
        return Results.Json(new { ok = false, error = mensaje }, statusCode: StatusCodes.Status503ServiceUnavailable);
    }
    return Results.Ok(new { ok = true, message = mensaje, data = detalle });
});

app.MapPost("/api/biometrico/verificar/detener", () =>
{
    manager.DetenerCaptura();
    return Results.Ok(new { ok = true, message = "Captura de verificación detenida." });
});

app.MapPost("/api/biometrico/verificar/cotejar", (CotejoRequest req) =>
{
    if (string.IsNullOrWhiteSpace(req.FeatureSetBase64))
    {
        return Results.BadRequest(new { ok = false, error = "El parámetro featureSetBase64 es obligatorio." });
    }

    var candidatos = (req.Candidatos ?? []).Select(c => new PlantillaCandidata(
        IdPersonal: c.IdPersonal,
        NumeroDedo: c.NumeroDedo,
        PlantillaBase64: c.PlantillaBase64 ?? string.Empty,
        NombreCompleto: c.NombreCompleto,
        Ci: c.Ci
    ));

    var resultado = manager.CotejarContraPlantillas(
        req.FeatureSetBase64,
        candidatos,
        req.ExcluirIdPersonal,
        req.ExcluirNumeroDedo
    );

    return Results.Ok(new
    {
        ok = true,
        data = new
        {
            coincide = resultado.Coincide,
            id_personal = resultado.IdPersonal,
            numero_dedo = resultado.NumeroDedo,
            nombre_completo = resultado.NombreCompleto,
            ci = resultado.Ci,
            far_achieved = resultado.FarAchieved,
        },
    });
});

app.Lifetime.ApplicationStopping.Register(() => manager.Dispose());

Console.WriteLine($"BioCheck Bridge DigitalPersona U.are.U 4500 escuchando en http://127.0.0.1:{port}");
var lectoresAlIniciar = manager.ObtenerLectores();
Console.WriteLine(lectoresAlIniciar.Count > 0
    ? $"Lector detectado: {lectoresAlIniciar[0].Producto} (Serial: {lectoresAlIniciar[0].Serial})"
    : "Aviso: Ningún lector DigitalPersona USB detectado al iniciar (se detectará al conectar).");

app.Run();

public sealed class ClienteWebSocket : IDisposable
{
    private readonly WebSocket _ws;
    private readonly SemaphoreSlim _envioLock = new(1, 1);

    public ClienteWebSocket(WebSocket ws) => _ws = ws;

    public async Task<bool> EnviarAsync(byte[] bytes)
    {
        if (_ws.State != WebSocketState.Open) return false;
        await _envioLock.WaitAsync();
        try
        {
            if (_ws.State != WebSocketState.Open) return false;
            await _ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None);
            return true;
        }
        catch
        {
            return false;
        }
        finally
        {
            _envioLock.Release();
        }
    }

    public void Dispose() => _envioLock.Dispose();
}

public sealed record CandidatoDto(
    int IdPersonal,
    int NumeroDedo,
    string? PlantillaBase64,
    string? NombreCompleto,
    string? Ci
);

public sealed record CotejoRequest(
    string FeatureSetBase64,
    List<CandidatoDto>? Candidatos,
    int? ExcluirIdPersonal,
    int? ExcluirNumeroDedo
);
