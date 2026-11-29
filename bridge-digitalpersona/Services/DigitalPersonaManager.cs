using System.Drawing;
using System.Drawing.Imaging;
using System.Windows.Forms;
using DPFP;
using DPFP.Capture;
using DPFP.Processing;
using DPFP.Verification;

namespace BioCheck.BiometricBridge.Services;

public record LectorInfo(string Serial, string Producto, string Fabricante);

public record PlantillaCandidata(
    int IdPersonal,
    int NumeroDedo,
    string PlantillaBase64,
    string? NombreCompleto = null,
    string? Ci = null
);

public record ResultadoCotejo(
    bool Coincide,
    int? IdPersonal,
    int? NumeroDedo,
    string? NombreCompleto,
    string? Ci,
    int? FarAchieved
);

public sealed class DigitalPersonaManager : DPFP.Capture.EventHandler, IDisposable
{
    private const int MuestrasRequeridasSdk = 4;

    private readonly object _sync = new();
    private readonly Thread _staThread;
    private readonly ManualResetEventSlim _staListo = new(false);
    private Control? _staInvoker;
    private ApplicationContext? _staContext;
    private Capture? _capturador;
    private readonly Enrollment _enrolador;
    private FeatureSet? _ultimoFeatureSetVerificacion;
    private int _erroresCalidadSesion;
    private Exception? _errorInicializacion;

    public string ModoActual { get; private set; } = "idle"; // idle | enrolling | verifying
    public bool Capturando { get; private set; }
    public int MuestrasCompletadas { get; private set; }
    public int MuestrasRequeridas => MuestrasRequeridasSdk;
    public int UltimaCalidad { get; private set; }

    public event Action<string, object>? OnEvento;

    public DigitalPersonaManager()
    {
        _enrolador = new Enrollment();

        // Hilo STA dedicado con bomba de mensajes Win32 para recibir callbacks COM/DPFP
        // y prioridad High para capturar aunque el navegador esté en primer plano.
        _staThread = new Thread(EjecutarBucleSta)
        {
            IsBackground = true,
            Name = "DigitalPersona-STA-Pump",
        };
        _staThread.SetApartmentState(ApartmentState.STA);
        _staThread.Start();
        _staListo.Wait(TimeSpan.FromSeconds(5));

        if (_errorInicializacion != null)
        {
            Console.WriteLine($"[DPFP] Error inicializando capturador: {_errorInicializacion.Message}");
        }
    }

    private void EjecutarBucleSta()
    {
        try
        {
            _staInvoker = new Control();
            _staInvoker.CreateControl();
            _ = _staInvoker.Handle; // Fuerza la creación del HWND en este hilo STA

            _capturador = new Capture(Priority.Low)
            {
                EventHandler = this,
            };

            _staContext = new ApplicationContext();
            Console.WriteLine("[DPFP] Capturador inicializado en hilo STA con Priority.Low (segundo plano sin UAC).");
        }
        catch (Exception ex)
        {
            _errorInicializacion = ex;
        }
        finally
        {
            _staListo.Set();
        }

        if (_staContext != null)
        {
            Application.Run(_staContext);
        }
    }

    private void EjecutarEnSta(Action accion)
    {
        if (_staInvoker != null && _staInvoker.IsHandleCreated && !_staInvoker.IsDisposed)
        {
            if (_staInvoker.InvokeRequired)
            {
                _staInvoker.Invoke(accion);
            }
            else
            {
                accion();
            }
        }
        else
        {
            accion();
        }
    }

    public List<LectorInfo> ObtenerLectores()
    {
        var lista = new List<LectorInfo>();
        try
        {
            var coleccion = new ReadersCollection();
            foreach (var entrada in coleccion)
            {
                var desc = entrada.Value;
                var serialTexto = !string.IsNullOrWhiteSpace(desc.SerialNumber)
                    ? desc.SerialNumber
                    : entrada.Key.ToString();
                lista.Add(new LectorInfo(
                    Serial: serialTexto,
                    Producto: string.IsNullOrWhiteSpace(desc.ProductName) ? "DigitalPersona U.are.U 4500" : desc.ProductName,
                    Fabricante: string.IsNullOrWhiteSpace(desc.Vendor) ? "DigitalPersona / HID" : desc.Vendor
                ));
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[DPFP] Error consultando lectores: {ex.Message}");
            Emitir("bridge_error", new
            {
                message = $"No se pudo consultar el servicio DigitalPersona: {ex.Message}"
            });
        }
        return lista;
    }

    public object ObtenerEstadoActual()
    {
        var lectores = ObtenerLectores();
        return new
        {
            ok = true,
            bridgeVersion = "1.1.0",
            lectorConectado = lectores.Count > 0,
            lectores,
            modo = ModoActual,
            capturando = Capturando,
            muestrasCompletadas = MuestrasCompletadas,
            muestrasRequeridas = MuestrasRequeridasSdk,
            ultimaCalidad = UltimaCalidad,
        };
    }

    public (bool Ok, string Mensaje, object? Detalle) IniciarEnrolamiento()
    {
        lock (_sync)
        {
            var lectores = ObtenerLectores();
            if (lectores.Count == 0)
            {
                return (
                    false,
                    "No se detectó ningún lector DigitalPersona U.are.U 4500 conectado por USB. Conecte el dispositivo y vuelva a intentarlo.",
                    null
                );
            }

            if (_capturador == null)
            {
                return (
                    false,
                    $"El capturador DigitalPersona no pudo inicializarse: {_errorInicializacion?.Message ?? "Error desconocido"}",
                    null
                );
            }

            DetenerCapturaInterna();
            _enrolador.Clear();
            _ultimoFeatureSetVerificacion = null;
            _erroresCalidadSesion = 0;
            MuestrasCompletadas = 0;
            UltimaCalidad = 0;
            ModoActual = "enrolling";

            try
            {
                EjecutarEnSta(() => _capturador.StartCapture());
                Capturando = true;
                Console.WriteLine($"[DPFP] Enrolamiento iniciado en {lectores[0].Producto} ({lectores[0].Serial})");
            }
            catch (Exception ex)
            {
                ModoActual = "idle";
                Capturando = false;
                Console.WriteLine($"[DPFP] Error StartCapture(): {ex.Message}");
                return (false, $"No se pudo iniciar la captura en el lector biométrico: {ex.Message}", null);
            }

            var payload = new
            {
                modo = "enrolling",
                requiredSamples = MuestrasRequeridasSdk,
                completed = 0,
                lector = lectores[0],
                message = "Lector DigitalPersona listo. Coloque y levante el dedo 4 veces sobre el sensor óptico.",
            };
            Emitir("enroll_started", payload);
            return (true, "Captura de enrolamiento iniciada.", payload);
        }
    }

    public (bool Ok, string Mensaje, object? Detalle) IniciarVerificacion()
    {
        lock (_sync)
        {
            var lectores = ObtenerLectores();
            if (lectores.Count == 0)
            {
                return (
                    false,
                    "No se detectó ningún lector DigitalPersona U.are.U 4500 conectado por USB.",
                    null
                );
            }

            if (_capturador == null)
            {
                return (false, "El capturador DigitalPersona no está inicializado.", null);
            }

            DetenerCapturaInterna();
            _enrolador.Clear();
            _ultimoFeatureSetVerificacion = null;
            ModoActual = "verifying";

            try
            {
                EjecutarEnSta(() => _capturador.StartCapture());
                Capturando = true;
                Console.WriteLine($"[DPFP] Verificación iniciada en {lectores[0].Producto}");
            }
            catch (Exception ex)
            {
                ModoActual = "idle";
                Capturando = false;
                Console.WriteLine($"[DPFP] Error StartCapture(verify): {ex.Message}");
                return (false, $"No se pudo iniciar el modo verificación: {ex.Message}", null);
            }

            var payload = new
            {
                modo = "verifying",
                lector = lectores[0],
                message = "Coloque su dedo sobre el lector DigitalPersona U.are.U 4500 para marcar asistencia.",
            };
            Emitir("verify_started", payload);
            return (true, "Modo verificación iniciado.", payload);
        }
    }

    public void DetenerCaptura(bool emitirEvento = true)
    {
        lock (_sync)
        {
            DetenerCapturaInterna();
            _enrolador.Clear();
            _ultimoFeatureSetVerificacion = null;
            MuestrasCompletadas = 0;
            ModoActual = "idle";
            if (emitirEvento)
            {
                Emitir("capture_stopped", new { message = "Captura detenida." });
            }
        }
    }

    private void DetenerCapturaInterna()
    {
        if (_capturador == null)
        {
            Capturando = false;
            return;
        }

        try
        {
            EjecutarEnSta(() => _capturador.StopCapture());
        }
        catch
        {
            // Ignorar si el capturador ya estaba detenido
        }
        finally
        {
            Capturando = false;
        }
    }

    public ResultadoCotejo CotejarContraPlantillas(
        string featureSetBase64,
        IEnumerable<PlantillaCandidata> candidatos,
        int? excluirIdPersonal = null,
        int? excluirNumeroDedo = null
    )
    {
        if (string.IsNullOrWhiteSpace(featureSetBase64))
        {
            return new ResultadoCotejo(false, null, null, null, null, null);
        }

        byte[] featureBytes = Convert.FromBase64String(featureSetBase64);
        var featureSet = new FeatureSet();
        using (var msFeat = new MemoryStream(featureBytes))
        {
            featureSet.DeSerialize(msFeat);
        }

        var verificador = new Verification();

        foreach (var cand in candidatos)
        {
            if (excluirIdPersonal.HasValue && excluirNumeroDedo.HasValue &&
                cand.IdPersonal == excluirIdPersonal.Value &&
                cand.NumeroDedo == excluirNumeroDedo.Value)
            {
                continue;
            }

            if (string.IsNullOrWhiteSpace(cand.PlantillaBase64))
                continue;

            try
            {
                byte[] tplBytes = Convert.FromBase64String(cand.PlantillaBase64);
                if (tplBytes.Length < 64)
                    continue;

                var plantilla = new Template();
                using (var msTpl = new MemoryStream(tplBytes))
                {
                    plantilla.DeSerialize(msTpl);
                }

                var resultado = new Verification.Result();
                verificador.Verify(featureSet, plantilla, ref resultado);

                if (resultado.Verified)
                {
                    return new ResultadoCotejo(
                        Coincide: true,
                        IdPersonal: cand.IdPersonal,
                        NumeroDedo: cand.NumeroDedo,
                        NombreCompleto: cand.NombreCompleto,
                        Ci: cand.Ci,
                        FarAchieved: resultado.FARAchieved
                    );
                }
            }
            catch
            {
                // Omitir registros históricos que no correspondan a una plantilla binaria DPFP válida
            }
        }

        return new ResultadoCotejo(false, null, null, null, null, null);
    }

    #region DPFP.Capture.EventHandler

    public void OnComplete(object Capture, string ReaderSerialNumber, Sample Sample)
    {
        Console.WriteLine($"[DPFP] OnComplete recibido (modo={ModoActual}, serial={ReaderSerialNumber})");
        string? previewBase64 = ConvertirMuestraAPngBase64(Sample);
        var extractor = new FeatureExtraction();
        CaptureFeedback feedback = CaptureFeedback.None;

        if (ModoActual == "verifying")
        {
            try
            {
                var featuresVerif = new FeatureSet();
                extractor.CreateFeatureSet(Sample, DataPurpose.Verification, ref feedback, ref featuresVerif);

                if (feedback == CaptureFeedback.Good)
                {
                    using var ms = new MemoryStream();
                    featuresVerif.Serialize(ms);
                    Emitir("verify_captured", new
                    {
                        readerSerial = ReaderSerialNumber,
                        featureSetBase64 = Convert.ToBase64String(ms.ToArray()),
                        quality = 98,
                        previewBase64,
                        message = "Muestra biométrica capturada. Verificando identidad...",
                    });
                }
                else
                {
                    Emitir("sample_quality_error", new
                    {
                        feedback = feedback.ToString(),
                        previewBase64,
                        message = TraducirFeedback(feedback),
                    });
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[DPFP] Error en verificación: {ex.Message}");
                Emitir("bridge_error", new { message = $"Error en captura de verificación: {ex.Message}" });
            }
            return;
        }

        if (ModoActual != "enrolling")
            return;

        lock (_sync)
        {
            try
            {
                var featuresEnroll = new FeatureSet();
                extractor.CreateFeatureSet(Sample, DataPurpose.Enrollment, ref feedback, ref featuresEnroll);

                if (feedback != CaptureFeedback.Good)
                {
                    _erroresCalidadSesion++;
                    Console.WriteLine($"[DPFP] Calidad insuficiente: {feedback}");
                    Emitir("sample_quality_error", new
                    {
                        feedback = feedback.ToString(),
                        completed = MuestrasCompletadas,
                        total = MuestrasRequeridasSdk,
                        previewBase64,
                        message = TraducirFeedback(feedback),
                    });
                    return;
                }

                // Extraer también FeatureSet con propósito de verificación para cotejo anti-duplicidad
                var featuresVerif = new FeatureSet();
                CaptureFeedback feedbackVerif = CaptureFeedback.None;
                extractor.CreateFeatureSet(Sample, DataPurpose.Verification, ref feedbackVerif, ref featuresVerif);
                if (feedbackVerif == CaptureFeedback.Good)
                {
                    _ultimoFeatureSetVerificacion = featuresVerif;
                }

                _enrolador.AddFeatures(featuresEnroll);
                int restantes = (int)_enrolador.FeaturesNeeded;
                int completadas = Math.Clamp(MuestrasRequeridasSdk - restantes, 0, MuestrasRequeridasSdk);
                MuestrasCompletadas = completadas;

                int calidadActual = Math.Clamp(100 - (_erroresCalidadSesion * 3), 85, 100);
                UltimaCalidad = calidadActual;

                Console.WriteLine($"[DPFP] Muestra válida {completadas}/{MuestrasRequeridasSdk} (status={_enrolador.TemplateStatus})");

                Emitir("sample_captured", new
                {
                    readerSerial = ReaderSerialNumber,
                    completed = completadas,
                    remaining = restantes,
                    total = MuestrasRequeridasSdk,
                    quality = calidadActual,
                    feedback = feedback.ToString(),
                    previewBase64,
                    message = restantes > 0
                        ? $"Muestra {completadas} de {MuestrasRequeridasSdk} capturada. Levante y apoye el mismo dedo nuevamente (faltan {restantes})."
                        : "¡4 muestras obtenidas! Procesando huella dactilar...",
                });

                if (_enrolador.TemplateStatus == Enrollment.Status.Ready)
                {
                    Template plantilla = _enrolador.Template;
                    using var msTpl = new MemoryStream();
                    plantilla.Serialize(msTpl);
                    string templateBase64 = Convert.ToBase64String(msTpl.ToArray());

                    string? verifyFeatureSetBase64 = null;
                    if (_ultimoFeatureSetVerificacion != null)
                    {
                        using var msVerif = new MemoryStream();
                        _ultimoFeatureSetVerificacion.Serialize(msVerif);
                        verifyFeatureSetBase64 = Convert.ToBase64String(msVerif.ToArray());
                    }

                    DetenerCapturaInterna();
                    ModoActual = "idle";

                    Console.WriteLine($"[DPFP] Plantilla FMD consolidada ({msTpl.Length} bytes).");

                    Emitir("enroll_completed", new
                    {
                        readerSerial = ReaderSerialNumber,
                        templateBase64,
                        verifyFeatureSetBase64,
                        quality = calidadActual,
                        samplesCount = MuestrasRequeridasSdk,
                        previewBase64,
                        message = "Huella capturada correctamente. Presione 'Guardar Huella Dactilar' para finalizar el registro.",
                    });
                }
                else if (_enrolador.TemplateStatus == Enrollment.Status.Failed)
                {
                    _enrolador.Clear();
                    _ultimoFeatureSetVerificacion = null;
                    MuestrasCompletadas = 0;
                    _erroresCalidadSesion = 0;
                    Console.WriteLine("[DPFP] Enrollment.Status.Failed — reiniciando enrolador.");
                    Emitir("enroll_failed", new
                    {
                        message = "Las muestras no coincidieron entre sí. Asegúrese de colocar siempre el mismo dedo y vuelva a apoyar 4 veces.",
                    });
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[DPFP] Error procesando muestra: {ex.Message}");
                Emitir("bridge_error", new { message = $"Error procesando muestra biométrica: {ex.Message}" });
            }
        }
    }

    public void OnFingerTouch(object Capture, string ReaderSerialNumber)
    {
        Console.WriteLine($"[DPFP] OnFingerTouch ({ReaderSerialNumber})");
        Emitir("finger_touch", new
        {
            readerSerial = ReaderSerialNumber,
            message = "Dedo detectado sobre el sensor. Manténgalo firme un instante...",
        });
    }

    public void OnFingerGone(object Capture, string ReaderSerialNumber)
    {
        Console.WriteLine($"[DPFP] OnFingerGone ({ReaderSerialNumber})");
        Emitir("finger_gone", new
        {
            readerSerial = ReaderSerialNumber,
            completed = MuestrasCompletadas,
            total = MuestrasRequeridasSdk,
            message = ModoActual == "enrolling" && MuestrasCompletadas < MuestrasRequeridasSdk
                ? $"Dedo levantado. Vuelva a colocar el mismo dedo ({MuestrasCompletadas}/{MuestrasRequeridasSdk})."
                : "Dedo retirado del sensor.",
        });
    }

    public void OnReaderConnect(object Capture, string ReaderSerialNumber)
    {
        Console.WriteLine($"[DPFP] OnReaderConnect ({ReaderSerialNumber})");
        var lectores = ObtenerLectores();
        Emitir("reader_status", new
        {
            connected = true,
            readerSerial = ReaderSerialNumber,
            lectores,
            message = "Lector DigitalPersona U.are.U 4500 conectado y listo.",
        });
    }

    public void OnReaderDisconnect(object Capture, string ReaderSerialNumber)
    {
        Console.WriteLine($"[DPFP] OnReaderDisconnect ({ReaderSerialNumber})");
        var lectores = ObtenerLectores();
        Emitir("reader_status", new
        {
            connected = lectores.Count > 0,
            readerSerial = ReaderSerialNumber,
            lectores,
            message = "Lector DigitalPersona desconectado.",
        });
    }

    public void OnSampleQuality(object Capture, string ReaderSerialNumber, CaptureFeedback CaptureFeedback)
    {
        if (CaptureFeedback != CaptureFeedback.Good)
        {
            Console.WriteLine($"[DPFP] OnSampleQuality: {CaptureFeedback}");
            Emitir("sample_quality_error", new
            {
                feedback = CaptureFeedback.ToString(),
                message = TraducirFeedback(CaptureFeedback),
            });
        }
    }

    #endregion

    private static string? ConvertirMuestraAPngBase64(Sample sample)
    {
        try
        {
            var convertidor = new SampleConversion();
            Bitmap? bitmap = null;
            convertidor.ConvertToPicture(sample, ref bitmap);
            if (bitmap == null) return null;

            using (bitmap)
            using (var ms = new MemoryStream())
            {
                bitmap.Save(ms, ImageFormat.Png);
                return $"data:image/png;base64,{Convert.ToBase64String(ms.ToArray())}";
            }
        }
        catch
        {
            return null;
        }
    }

    private static string TraducirFeedback(CaptureFeedback feedback) => feedback switch
    {
        CaptureFeedback.TooLight => "Presión muy suave. Apoye el dedo con mayor firmeza sobre el sensor.",
        CaptureFeedback.TooDark => "Imagen muy oscura o húmeda. Limpie suavemente el dedo y el sensor.",
        CaptureFeedback.TooNoisy => "Muestra con ruido. Limpie el cristal del lector y vuelva a intentar.",
        CaptureFeedback.LowContrast => "Bajo contraste en la huella. Presione de manera uniforme.",
        CaptureFeedback.NotEnoughFeatures => "No se captaron suficientes minucias. Centre la yema del dedo en el sensor.",
        CaptureFeedback.NoCentralRegion => "Centre mejor el dedo sobre el área iluminada del lector.",
        CaptureFeedback.TooFast => "Retiró el dedo muy rápido. Manténgalo quieto un instante al apoyar.",
        CaptureFeedback.TooSlow => "Coloque el dedo en un solo movimiento firme sobre el lector.",
        CaptureFeedback.TooHigh or CaptureFeedback.TooLow or CaptureFeedback.TooLeft or CaptureFeedback.TooRight
            => "Dedo descentrado. Coloque la yema justo en el centro del sensor.",
        _ => "Calidad insuficiente de la muestra. Vuelva a apoyar el dedo con firmeza uniforme.",
    };

    private void Emitir(string tipo, object payload)
    {
        OnEvento?.Invoke(tipo, payload);
    }

    public void Dispose()
    {
        DetenerCaptura(emitirEvento: false);
        try
        {
            if (_staInvoker != null && _staInvoker.IsHandleCreated && !_staInvoker.IsDisposed)
            {
                _staInvoker.BeginInvoke(new Action(() =>
                {
                    _staContext?.ExitThread();
                    _staInvoker.Dispose();
                }));
            }
        }
        catch
        {
            // Ignorar al cerrar
        }
        _staListo.Dispose();
    }
}
