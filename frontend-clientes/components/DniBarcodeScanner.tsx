'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, ImagePlus, ShieldCheck, X, AlertCircle } from 'lucide-react';
import { DniEscaneado, parsearCodigoDniCliente } from '@/lib/dniBarcodeParser';

interface DniBarcodeScannerProps {
  expectedDni?: string;
  onSuccess: (datos: DniEscaneado) => void;
  onCancel?: () => void;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => {
      detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
    };
  }
}

export default function DniBarcodeScanner({ expectedDni, onSuccess, onCancel }: DniBarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [camaraActiva, setCamaraActiva] = useState(false);
  const [cargandoCamara, setCargandoCamara] = useState(false);
  const [procesandoFoto, setProcesandoFoto] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const detenerCamara = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamaraActiva(false);
  }, []);

  useEffect(() => {
    return () => detenerCamara();
  }, [detenerCamara]);

  const procesarCadena = useCallback(
    (raw: string): boolean => {
      const datos = parsearCodigoDniCliente(raw);
      if (!datos) return false;

      if (expectedDni && datos.dni !== expectedDni.replace(/\D/g, '').replace(/^0+/, '')) {
        setErrorMsg(
          `El código de barras corresponde al DNI ${datos.dni}, pero ingresaste ${expectedDni}. Escaneá tu propio DNI.`
        );
        return false;
      }

      detenerCamara();
      setErrorMsg(null);
      onSuccess(datos);
      return true;
    },
    [detenerCamara, expectedDni, onSuccess]
  );

  // Bucle de escaneo cuando la cámara en vivo está encendida
  useEffect(() => {
    if (!camaraActiva) return;
    let cancelado = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let zxingReader: ((input: ImageData, opts: any) => Promise<Array<{ text: string }>>) | null = null;
    let nativeDetector: InstanceType<NonNullable<Window['BarcodeDetector']>> | null = null;

    const inicializarYLer = async () => {
      try {
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window && window.BarcodeDetector) {
          nativeDetector = new window.BarcodeDetector({ formats: ['pdf417'] });
        }
      } catch {
        nativeDetector = null;
      }

      if (!nativeDetector) {
        const mod = await import('zxing-wasm/reader');
        mod.prepareZXingModule({
          overrides: {
            locateFile: (path: string) => (path.endsWith('.wasm') ? '/zxing_reader.wasm' : path),
          },
        });
        zxingReader = mod.readBarcodes;
      }

      const escanearFrame = async () => {
        if (cancelado) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
          try {
            if (nativeDetector) {
              const encontrados = await nativeDetector.detect(video);
              for (const item of encontrados) {
                if (item.rawValue && procesarCadena(item.rawValue)) return;
              }
            } else if (zxingReader) {
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const results = await zxingReader(imgData, {
                  formats: ['PDF417'],
                  tryHarder: true,
                  maxNumberOfSymbols: 1,
                });
                for (const r of results) {
                  if (r.text && procesarCadena(r.text)) return;
                }
              }
            }
          } catch {
            // Ignorar errores puntuales de frame
          }
        }
        if (!cancelado) {
          timer = setTimeout(escanearFrame, 280);
        }
      };

      escanearFrame();
    };

    inicializarYLer();

    return () => {
      cancelado = true;
      if (timer) clearTimeout(timer);
    };
  }, [camaraActiva, procesarCadena]);

  const iniciarCamara = async () => {
    setErrorMsg(null);
    setCargandoCamara(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Tu navegador no permite abrir la cámara en vivo. Probá sacando una foto con el botón de abajo.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamaraActiva(true);
    } catch {
      setErrorMsg('No pudimos acceder a la cámara. Permití el acceso o sacá una foto con el botón de abajo.');
    } finally {
      setCargandoCamara(false);
    }
  };

  const handleFotoSeleccionada = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    // Limpiar el input inmediatamente para no retener referencia
    e.target.value = '';
    if (!archivo) return;

    setErrorMsg(null);
    setProcesandoFoto(true);
    try {
      const mod = await import('zxing-wasm/reader');
      mod.prepareZXingModule({
        overrides: {
          locateFile: (path: string) => (path.endsWith('.wasm') ? '/zxing_reader.wasm' : path),
        },
      });

      const resultados = await mod.readBarcodes(archivo, {
        formats: ['PDF417'],
        tryHarder: true,
        maxNumberOfSymbols: 1,
      });

      let leido = false;
      for (const r of resultados) {
        if (r.text && procesarCadena(r.text)) {
          leido = true;
          break;
        }
      }

      if (!leido) {
        setErrorMsg(
          'No pudimos leer el código de barras de esa foto. Buscá buena luz y enfocá bien el código de barras que trae el frente de tu DNI.'
        );
      }
    } catch {
      setErrorMsg('Error al leer la foto del DNI. Probá de nuevo con buena luz.');
    } finally {
      setProcesandoFoto(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 space-y-1.5">
        <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
          Escaneá el código de barras que trae el frente de tu DNI
        </p>
        <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90 leading-relaxed">
          Es el rectángulo con rayitas y puntos que está en la parte de adelante de tu DNI tarjeta.
        </p>
        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 pt-0.5">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>No guardamos ni subimos la foto: se lee en tu celular y se descarta al instante.</span>
        </p>
      </div>

      {camaraActiva && (
        <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] border border-slate-700">
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          {/* Guía visual horizontal para alinear el código de barras */}
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4">
            <div className="w-full max-w-[280px] h-24 border-2 border-emerald-400 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-end justify-center pb-1">
              <span className="text-[10px] font-bold text-emerald-300 bg-black/60 px-2 py-0.5 rounded">
                Alineá el código de barras acá
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={detenerCamara}
            className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80"
            aria-label="Cerrar cámara"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <canvas ref={canvasRef} className="hidden" />

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2">
        {!camaraActiva && (
          <button
            type="button"
            onClick={iniciarCamara}
            disabled={cargandoCamara || procesandoFoto}
            className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            <span>{cargandoCamara ? 'Abriendo cámara...' : 'Abrir cámara y escanear DNI'}</span>
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFotoSeleccionada}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={procesandoFoto || cargandoCamara}
          className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          <ImagePlus className="w-4 h-4" />
          <span>{procesandoFoto ? 'Leyendo código de barras...' : '¿No enfoca? Sacá una foto al DNI'}</span>
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={() => {
              detenerCamara();
              onCancel();
            }}
            className="text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 py-1 font-semibold"
          >
            Cancelar
          </button>
        )}
      </div>
    </div>
  );
}
