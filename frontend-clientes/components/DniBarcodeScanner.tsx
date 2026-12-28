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

async function cargarZxingReader() {
  const mod = await import('zxing-wasm/reader');
  mod.prepareZXingModule({
    overrides: {
      locateFile: (path: string) => (path.endsWith('.wasm') ? '/zxing_reader.wasm' : path),
    },
  });
  return mod.readBarcodes;
}

function describirFormatoNoReconocido(raw: string): string {
  const texto = raw.trim();
  if (/^https?:\/\//i.test(texto)) {
    try {
      const u = new URL(texto);
      return `URL (${u.origin}${u.pathname}, ${texto.length} caracteres)`;
    } catch {
      return `URL (${texto.length} caracteres)`;
    }
  }
  if (texto.startsWith('{') && texto.endsWith('}')) {
    try {
      const obj = JSON.parse(texto);
      if (obj && typeof obj === 'object') {
        return `JSON (claves: ${Object.keys(obj).slice(0, 8).join(', ')})`;
      }
    } catch {
      // No es JSON válido
    }
  }
  if (texto.includes('@')) {
    const campos = texto.split('@').map((p, idx) => {
      const s = p.trim();
      if (!s) return `${idx}:vacío`;
      if (/^\d+$/.test(s)) return `${idx}:num(${s.length})`;
      if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return `${idx}:fecha`;
      if (/^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s'´¨-]+$/.test(s)) return `${idx}:txt(${s.length})`;
      return `${idx}:mix(${s.length})`;
    });
    return `Texto con '@' (${campos.length} campos, ${texto.length} chars): [${campos.join(', ')}]`;
  }
  const prefijo = texto.slice(0, 12).replace(/\d/g, '#');
  return `Texto sin '@' (${texto.length} caracteres, inicio: "${prefijo}...")`;
}

export default function DniBarcodeScanner({ expectedDni, onSuccess, onCancel }: DniBarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tipoCodigo, setTipoCodigo] = useState<'barcode' | 'qr'>('barcode');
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
      if (!datos) {
        if (raw && raw.trim().length > 0) {
          setErrorMsg(
            `Leímos el código, pero su formato no es compatible (${describirFormatoNoReconocido(raw)}). Si tu DNI tiene QR encriptado, comunicate con la central.`
          );
        }
        return false;
      }

      if (expectedDni && datos.dni !== expectedDni.replace(/\D/g, '').replace(/^0+/, '')) {
        setErrorMsg(
          `El código corresponde al DNI ${datos.dni}, pero ingresaste ${expectedDni}. Escaneá tu propio DNI.`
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

  // Conectar el stream al <video> una vez montado y ejecutar el bucle de escaneo
  useEffect(() => {
    if (!camaraActiva) return;
    let cancelado = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let zxingReader: Awaited<ReturnType<typeof cargarZxingReader>> | null = null;
    let nativeDetector: InstanceType<NonNullable<Window['BarcodeDetector']>> | null = null;

    const inicializarYLer = async () => {
      const video = videoRef.current;
      const stream = streamRef.current;
      if (video && stream) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // Algunos navegadores ya inician con autoPlay
        }
      }

      try {
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window && window.BarcodeDetector) {
          nativeDetector = new window.BarcodeDetector({ formats: ['pdf417', 'qr_code'] });
        }
      } catch {
        nativeDetector = null;
      }

      if (!nativeDetector) {
        try {
          zxingReader = await cargarZxingReader();
        } catch {
          if (!cancelado) {
            setErrorMsg('No pudimos cargar el lector en vivo. Probá sacando una foto con el botón de abajo.');
          }
          return;
        }
      }

      const escanearFrame = async () => {
        if (cancelado) return;
        const vid = videoRef.current;
        const canvas = canvasRef.current;
        if (vid && canvas && vid.readyState >= 2 && vid.videoWidth > 0) {
          try {
            if (nativeDetector) {
              const encontrados = await nativeDetector.detect(vid);
              for (const item of encontrados) {
                if (item.rawValue && procesarCadena(item.rawValue)) return;
              }
            } else if (zxingReader) {
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                canvas.width = vid.videoWidth;
                canvas.height = vid.videoHeight;
                ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const results = await zxingReader(imgData, {
                  formats: ['PDF417', 'QRCode'],
                  tryHarder: true,
                  tryRotate: true,
                  tryInvert: true,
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
          // @ts-ignore - focusMode no está tipado en todos los DOM libs
          advanced: [{ focusMode: 'continuous' }],
        },
        audio: false,
      });
      streamRef.current = stream;
      setCamaraActiva(true);
    } catch {
      setErrorMsg('No pudimos acceder a la cámara. Permití el acceso o sacá una foto con el botón de abajo.');
    } finally {
      setCargandoCamara(false);
    }
  };

  const handleFotoSeleccionada = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo) return;

    setErrorMsg(null);
    setProcesandoFoto(true);
    let bitmap: ImageBitmap | null = null;
    let leyoCodigoIncompatible = false;
    try {
      // 1) Intentar con BarcodeDetector nativo primero si existe
      if (typeof window !== 'undefined' && 'BarcodeDetector' in window && window.BarcodeDetector) {
        try {
          const detector = new window.BarcodeDetector({ formats: ['pdf417', 'qr_code'] });
          bitmap = await createImageBitmap(archivo);
          const encontrados = await detector.detect(bitmap);
          for (const item of encontrados) {
            if (item.rawValue) {
              if (procesarCadena(item.rawValue)) return;
              leyoCodigoIncompatible = true;
            }
          }
        } catch {
          // Seguir con zxing-wasm
        }
      }

      // 2) Normalizar orientación EXIF y probar en resoluciones óptimas con zxing-wasm
      if (!bitmap) {
        bitmap = await createImageBitmap(archivo);
      }

      const readBarcodes = await cargarZxingReader();
      const canvas = canvasRef.current || document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Sin contexto 2D');

      const intentosMaxLado = [1800, 1200, Math.max(bitmap.width, bitmap.height)];
      const binarizers: Array<'LocalAverage' | 'GlobalHistogram'> = ['LocalAverage', 'GlobalHistogram'];

      for (const maxLado of intentosMaxLado) {
        const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
        const w = Math.max(1, Math.round(bitmap.width * escala));
        const h = Math.max(1, Math.round(bitmap.height * escala));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(bitmap, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);

        for (const binarizer of binarizers) {
          const resultados = await readBarcodes(imgData, {
            formats: ['PDF417', 'QRCode'],
            tryHarder: true,
            tryRotate: true,
            tryInvert: true,
            tryDenoise: true,
            binarizer,
            maxNumberOfSymbols: 1,
          });
          for (const r of resultados) {
            if (r.text) {
              if (procesarCadena(r.text)) return;
              leyoCodigoIncompatible = true;
            }
          }
        }
      }

      if (!leyoCodigoIncompatible) {
        setErrorMsg(
          'No pudimos leer el código de barras ni el QR de esa foto. Acercate un poco más con buena luz, evitando reflejos del plástico.'
        );
      }
    } catch {
      setErrorMsg('Error al leer la foto del DNI. Probá de nuevo con buena luz.');
    } finally {
      if (bitmap) bitmap.close();
      setProcesandoFoto(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80">
        <button
          type="button"
          onClick={() => {
            setTipoCodigo('barcode');
            setErrorMsg(null);
          }}
          className={`py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            tipoCodigo === 'barcode'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/60'
          }`}
        >
          Código de barras
        </button>
        <button
          type="button"
          onClick={() => {
            setTipoCodigo('qr');
            setErrorMsg(null);
          }}
          className={`py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            tipoCodigo === 'qr'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/60'
          }`}
        >
          Código QR (DNI nuevo)
        </button>
      </div>

      <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 space-y-1.5">
        <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
          {tipoCodigo === 'barcode'
            ? 'Escaneá el código de barras del frente de tu DNI'
            : 'Escaneá el código QR de tu DNI'}
        </p>
        <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90 leading-relaxed">
          {tipoCodigo === 'barcode'
            ? 'Es el rectángulo con rayitas y puntos que está en la parte de adelante de tu DNI tarjeta.'
            : 'Apuntá al código QR que trae el nuevo DNI para leer tus datos automáticamente.'}
        </p>
        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 pt-0.5">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>No guardamos ni subimos la foto: se lee en tu celular y se descarta al instante.</span>
        </p>
      </div>

      {camaraActiva && (
        <div className="relative rounded-2xl overflow-hidden bg-black aspect-[4/3] border border-slate-700">
          <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4">
            <div
              className={`border-2 border-emerald-400 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-end justify-center pb-1 ${
                tipoCodigo === 'barcode' ? 'w-full max-w-[280px] h-24' : 'w-44 h-44'
              }`}
            >
              <span className="text-[10px] font-bold text-emerald-300 bg-black/60 px-2 py-0.5 rounded">
                {tipoCodigo === 'barcode' ? 'Alineá el código de barras acá' : 'Alineá el código QR acá'}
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
          <span>{procesandoFoto ? 'Leyendo código...' : '¿No enfoca? Sacá una foto al DNI'}</span>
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
