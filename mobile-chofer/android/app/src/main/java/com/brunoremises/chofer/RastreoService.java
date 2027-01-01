package com.brunoremises.chofer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Rastreo GPS del chofer mientras está conectado, independiente de la pantalla de la app.
 *
 * El plugin de GPS de Capacitor entrega la ubicación a la página web, y Android la destruye
 * al cerrar la app: el chofer seguía "en línea" pero dejaba de moverse en el mapa.
 * Este servicio en primer plano obtiene la ubicación y la envía él mismo a
 * POST /api/choferes/ubicacion, así que sigue funcionando con la app cerrada.
 *
 * Se detiene cuando el chofer se desconecta desde la app, cuando el servidor responde que ya
 * no está en línea, o cuando la sesión venció y no se pudo renovar.
 */
public class RastreoService extends Service {
    private static final String TAG = "RastreoChofer";
    static final String PREFS = "rastreo_chofer";
    static final String CANAL = "rastreo_turno";
    static final String CANAL_RADARES = "radares_alerta";
    static final String PREF_RADARES_HABILITADO = "radares_habilitado";
    static final String PREF_RADARES_MODO = "radares_modo";
    static final String PREF_RADARES_JSON = "radares_json";
    static final String PREF_RADARES_SYNC_AT = "radares_sync_at";
    private static final int NOTIFICATION_ID = 28352;
    private static final int RADAR_NOTIFICATION_ID = 28353;
    private static final long RADAR_SYNC_INTERVAL_MS = 15 * 60_000L;

    // Envío al servidor: como mucho cada 4 s en movimiento; si está quieto, reenvía cada 45 s
    // para que la central sepa que sigue con la app activa.
    private static final long ENVIO_MIN_MS = 4_000;
    private static final long LATIDO_MS = 45_000;

    // Escucha de la página web cuando está abierta (la registra RastreoChoferPlugin)
    interface Escucha {
        void onUbicacion(Location location);
    }
    static volatile Escucha escucha;
    static volatile boolean corriendo = false;
    static volatile boolean appEnPrimerPlano = false;
    private static volatile RastreoService instanciaActiva;

    private FusedLocationProviderClient client;
    private LocationCallback callback;
    private final ExecutorService red = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final RadarDetector radarDetector = new RadarDetector();
    private TextToSpeech tts;
    private volatile boolean ttsListo = false;
    private volatile boolean radaresHabilitados = false;
    private volatile String radaresModo = "ambos";
    private volatile boolean sincronizandoRadares = false;
    private volatile Location ultima;
    private volatile long ultimoEnvio = 0;
    private volatile boolean enviando = false;

    private final Runnable latido = new Runnable() {
        @Override
        public void run() {
            Location l = ultima;
            if (l != null && System.currentTimeMillis() - ultimoEnvio >= LATIDO_MS) {
                enviar(l);
            }
            handler.postDelayed(this, LATIDO_MS);
        }
    };

    static void iniciar(Context ctx) {
        Intent i = new Intent(ctx, RastreoService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(i);
        } else {
            ctx.startService(i);
        }
    }

    static void detener(Context ctx) {
        ctx.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("activo", false).apply();
        ctx.stopService(new Intent(ctx, RastreoService.class));
    }

    static void recargarConfigRadares() {
        RastreoService s = instanciaActiva;
        if (s != null) {
            s.cargarRadaresDesdePrefs();
        }
    }

    static void registrarAlertaDesdeWeb(String radarId) {
        RastreoService s = instanciaActiva;
        if (s != null && radarId != null) {
            s.radarDetector.registrarAvisoExterno(radarId, System.currentTimeMillis());
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        instanciaActiva = this;
        // Android exige mostrar la notificación enseguida al iniciar un servicio en primer plano
        if (!promover()) {
            return START_NOT_STICKY;
        }

        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean("activo", false) || prefs.getString("apiUrl", "").isEmpty()) {
            pararTodo();
            return START_NOT_STICKY;
        }

        cargarRadaresDesdePrefs();
        sincronizarRadaresSiHaceFalta(prefs);

        if (client == null) {
            arrancarUbicacion();
        }
        corriendo = true;
        // Si Android mata el proceso por memoria, lo vuelve a levantar y retoma desde las preferencias
        return START_STICKY;
    }

    private boolean promover() {
        crearCanal();
        Intent abrir = new Intent(this, MainActivity.class);
        abrir.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                this, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, CANAL)
                .setContentTitle("Remises Bruno · Turno activo")
                .setContentText("Tu ubicación se comparte con la central mientras estés conectado.")
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setContentIntent(pi)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, n);
            }
        } catch (Exception e) {
            // Sin permiso de ubicación Android 14 no deja iniciar el servicio: apagarlo ya,
            // si no Android cierra la app por no haber mostrado la notificación a tiempo
            Log.w(TAG, "No se pudo iniciar el servicio en primer plano", e);
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("activo", false).apply();
            stopSelf();
            return false;
        }
        return true;
    }

    private void crearCanal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager m = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (m == null) return;
        if (m.getNotificationChannel(CANAL) == null) {
            NotificationChannel c = new NotificationChannel(
                    CANAL, "Ubicación en turno activo", NotificationManager.IMPORTANCE_MIN);
            c.setShowBadge(false);
            c.enableLights(false);
            c.enableVibration(false);
            c.setSound(null, null);
            m.createNotificationChannel(c);
        }
        if (m.getNotificationChannel(CANAL_RADARES) == null) {
            NotificationChannel rc = new NotificationChannel(
                    CANAL_RADARES, "Alertas de radares", NotificationManager.IMPORTANCE_HIGH);
            rc.setDescription("Avisos de proximidad a radares mientras estás conectado");
            rc.enableLights(true);
            rc.enableVibration(true);
            rc.setVibrationPattern(new long[]{0, 250, 120, 250});
            m.createNotificationChannel(rc);
        }
    }

    private void arrancarUbicacion() {
        client = LocationServices.getFusedLocationProviderClient(this);
        LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 3_000)
                .setMinUpdateIntervalMillis(2_000)
                .setMinUpdateDistanceMeters(5)
                .build();
        callback = new LocationCallback() {
            @Override
            public void onLocationResult(LocationResult result) {
                Location l = result.getLastLocation();
                if (l == null) return;
                ultima = l;
                Escucha e = escucha;
                if (e != null) {
                    try { e.onUbicacion(l); } catch (Exception ignored) {}
                }
                evaluarRadaresSegundoPlano(l);
                if (System.currentTimeMillis() - ultimoEnvio >= ENVIO_MIN_MS) {
                    enviar(l);
                }
            }
        };
        try {
            client.requestLocationUpdates(req, callback, Looper.getMainLooper());
        } catch (SecurityException e) {
            Log.w(TAG, "Sin permiso de ubicación", e);
        }
        handler.removeCallbacks(latido);
        handler.postDelayed(latido, LATIDO_MS);
    }

    private void enviar(final Location l) {
        if (enviando) return;
        enviando = true;
        ultimoEnvio = System.currentTimeMillis();
        red.execute(() -> {
            try {
                enviarAhora(l, true);
            } finally {
                enviando = false;
            }
        });
    }

    private void enviarAhora(Location l, boolean reintentarConRefresh) {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean("activo", false)) {
            handler.post(this::pararTodo);
            return;
        }
        String apiUrl = prefs.getString("apiUrl", "");
        String token = prefs.getString("accessToken", "");
        try {
            JSONObject body = new JSONObject();
            body.put("lat", l.getLatitude());
            body.put("lng", l.getLongitude());
            body.put("estado", "disponible");
            Respuesta r = post(apiUrl + "/choferes/ubicacion", body.toString(), token);

            if (r.codigo == 401 && reintentarConRefresh) {
                if (renovarSesion(prefs, apiUrl)) {
                    enviarAhora(l, false);
                } else {
                    Log.w(TAG, "Sesión vencida: se detiene el rastreo");
                    detenerDesdeServicio();
                }
                return;
            }
            // El servidor descarta la ubicación si el chofer ya no está en línea (se desconectó
            // desde otro lado o la central lo sacó): no tiene sentido seguir rastreando.
            if (r.codigo == 200 && "offline".equals(motivo(r.cuerpo))) {
                Log.i(TAG, "El chofer ya no está en línea: se detiene el rastreo");
                detenerDesdeServicio();
            }
        } catch (Exception e) {
            // Sin señal: se reintenta con la próxima ubicación o el próximo latido
            Log.d(TAG, "Error enviando ubicación: " + e.getMessage());
        }
    }

    private static String motivo(String cuerpo) {
        try {
            return new JSONObject(cuerpo).optString("reason", "");
        } catch (Exception e) {
            return "";
        }
    }

    private boolean renovarSesion(SharedPreferences prefs, String apiUrl) {
        String refresh = prefs.getString("refreshToken", "");
        if (refresh.isEmpty()) return false;
        try {
            JSONObject body = new JSONObject();
            body.put("refreshToken", refresh);
            Respuesta r = post(apiUrl + "/auth/refresh", body.toString(), null);
            if (r.codigo != 200) return false;
            JSONObject data = new JSONObject(r.cuerpo).optJSONObject("data");
            String nuevo = data != null ? data.optString("accessToken", "") : "";
            if (nuevo.isEmpty()) return false;
            prefs.edit().putString("accessToken", nuevo).apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static class Respuesta {
        int codigo;
        String cuerpo = "";
    }

    private Respuesta post(String url, String json, String token) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setRequestMethod("POST");
            c.setConnectTimeout(10_000);
            c.setReadTimeout(10_000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            if (token != null && !token.isEmpty()) {
                c.setRequestProperty("Authorization", "Bearer " + token);
            }
            try (OutputStream os = c.getOutputStream()) {
                os.write(json.getBytes(StandardCharsets.UTF_8));
            }
            Respuesta r = new Respuesta();
            r.codigo = c.getResponseCode();
            InputStream is = r.codigo < 400 ? c.getInputStream() : c.getErrorStream();
            if (is != null) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    String linea;
                    while ((linea = br.readLine()) != null && sb.length() < 4096) sb.append(linea);
                }
                r.cuerpo = sb.toString();
            }
            return r;
        } finally {
            c.disconnect();
        }
    }

    private Respuesta get(String url, String token) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setRequestMethod("GET");
            c.setConnectTimeout(10_000);
            c.setReadTimeout(15_000);
            if (token != null && !token.isEmpty()) {
                c.setRequestProperty("Authorization", "Bearer " + token);
            }
            Respuesta r = new Respuesta();
            r.codigo = c.getResponseCode();
            InputStream is = r.codigo < 400 ? c.getInputStream() : c.getErrorStream();
            if (is != null) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    String linea;
                    while ((linea = br.readLine()) != null && sb.length() < 2_000_000) sb.append(linea);
                }
                r.cuerpo = sb.toString();
            }
            return r;
        } finally {
            c.disconnect();
        }
    }

    private void cargarRadaresDesdePrefs() {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        radaresHabilitados = prefs.getBoolean(PREF_RADARES_HABILITADO, false);
        String modo = prefs.getString(PREF_RADARES_MODO, "ambos");
        if ("voz".equals(modo) || "sonido".equals(modo) || "silencio".equals(modo) || "ambos".equals(modo)) {
            radaresModo = modo;
        } else {
            radaresModo = "ambos";
        }
        String json = prefs.getString(PREF_RADARES_JSON, "");
        radarDetector.cargarDesdeJson(json);
    }

    private void sincronizarRadaresSiHaceFalta(SharedPreferences prefs) {
        if (sincronizandoRadares) return;
        long ultimoSync = prefs.getLong(PREF_RADARES_SYNC_AT, 0L);
        long ahora = System.currentTimeMillis();
        if (radarDetector.tieneRadares() && (ahora - ultimoSync) < RADAR_SYNC_INTERVAL_MS) {
            return;
        }
        String apiUrl = prefs.getString("apiUrl", "");
        String token = prefs.getString("accessToken", "");
        if (apiUrl.isEmpty() || token.isEmpty()) return;

        sincronizandoRadares = true;
        red.execute(() -> {
            try {
                sincronizarRadaresAhora(true);
            } finally {
                sincronizandoRadares = false;
            }
        });
    }

    private void sincronizarRadaresAhora(boolean reintentarConRefresh) {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String apiUrl = prefs.getString("apiUrl", "");
        String token = prefs.getString("accessToken", "");
        if (apiUrl.isEmpty() || token.isEmpty()) return;
        try {
            Respuesta r = get(apiUrl + "/radares/chofer", token);
            if (r.codigo == 401 && reintentarConRefresh) {
                if (renovarSesion(prefs, apiUrl)) {
                    sincronizarRadaresAhora(false);
                }
                return;
            }
            if (r.codigo != 200 || r.cuerpo.isEmpty()) return;
            JSONObject root = new JSONObject(r.cuerpo);
            if (!root.optBoolean("success", false)) return;
            JSONObject data = root.optJSONObject("data");
            if (data == null) return;

            boolean hab = data.optBoolean("habilitado", false);
            String radaresJson = hab && data.has("radares") ? data.getJSONArray("radares").toString() : "[]";
            prefs.edit()
                    .putBoolean(PREF_RADARES_HABILITADO, hab)
                    .putString(PREF_RADARES_JSON, radaresJson)
                    .putLong(PREF_RADARES_SYNC_AT, System.currentTimeMillis())
                    .apply();
            cargarRadaresDesdePrefs();
        } catch (Exception e) {
            Log.d(TAG, "Error sincronizando radares en segundo plano: " + e.getMessage());
        }
    }

    private void evaluarRadaresSegundoPlano(Location l) {
        if (!radaresHabilitados || !radarDetector.tieneRadares()) return;
        boolean soloEstado = appEnPrimerPlano;
        RadarDetector.ResultadoAlerta alerta = radarDetector.evaluar(l, System.currentTimeMillis(), soloEstado);
        if (alerta == null) return;

        String modo = radaresModo;
        if (!"silencio".equals(modo)) {
            mostrarNotificacionRadar(alerta);
            if ("sonido".equals(modo) || "ambos".equals(modo)) {
                reproducirTonoRadarNativo();
            }
            if ("voz".equals(modo) || "ambos".equals(modo)) {
                hablarRadarSegundoPlano(alerta);
            }
        }
        reportarAlertaRadarBackend(alerta, l, modo);
    }

    private void mostrarNotificacionRadar(RadarDetector.ResultadoAlerta alerta) {
        try {
            crearCanal();
            NotificationManager m = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (m == null) return;

            int dist = Math.max(50, (int) (Math.round(alerta.distanciaM / 50.0) * 50));
            String titulo = "Radar a " + dist + " m";
            StringBuilder detalle = new StringBuilder();
            if (alerta.radar.nombre != null && !alerta.radar.nombre.isEmpty()) {
                detalle.append(alerta.radar.nombre);
            } else {
                detalle.append("Radar cercano");
            }
            if (alerta.radar.velocidadMaxima != null && alerta.radar.velocidadMaxima > 0) {
                detalle.append(" · Máx ").append(alerta.radar.velocidadMaxima).append(" km/h");
            }

            Intent abrir = new Intent(this, MainActivity.class);
            abrir.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(
                    this, 1, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            NotificationCompat.Builder b = new NotificationCompat.Builder(this, CANAL_RADARES)
                    .setContentTitle(titulo)
                    .setContentText(detalle.toString())
                    .setSmallIcon(android.R.drawable.ic_dialog_alert)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                    .setAutoCancel(true)
                    .setTimeoutAfter(20_000)
                    .setContentIntent(pi);

            m.notify(RADAR_NOTIFICATION_ID, b.build());
        } catch (Exception e) {
            Log.d(TAG, "Error mostrando notificación de radar: " + e.getMessage());
        }
    }

    private void reproducirTonoRadarNativo() {
        try {
            ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 95);
            tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 450);
            handler.postDelayed(() -> {
                try { tg.release(); } catch (Exception ignored) {}
            }, 650);
        } catch (Exception ignored) {}
    }

    private void hablarRadarSegundoPlano(RadarDetector.ResultadoAlerta alerta) {
        int dist = Math.max(50, (int) (Math.round(alerta.distanciaM / 50.0) * 50));
        String vel = (alerta.radar.velocidadMaxima != null && alerta.radar.velocidadMaxima > 0)
                ? ", máxima " + alerta.radar.velocidadMaxima
                : "";
        final String mensaje = "Atención, radar a " + dist + " metros" + vel;

        if (tts != null && ttsListo) {
            try {
                tts.speak(mensaje, TextToSpeech.QUEUE_FLUSH, null, "radar_bg_tts");
            } catch (Exception ignored) {}
            return;
        }
        if (tts == null) {
            tts = new TextToSpeech(getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    int res = tts.setLanguage(new Locale("es", "AR"));
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(new Locale("es"));
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        tts.setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build());
                    }
                    ttsListo = true;
                    try {
                        tts.speak(mensaje, TextToSpeech.QUEUE_FLUSH, null, "radar_bg_tts");
                    } catch (Exception ignored) {}
                }
            });
        }
    }

    private void reportarAlertaRadarBackend(
            final RadarDetector.ResultadoAlerta alerta,
            final Location l,
            final String modo
    ) {
        red.execute(() -> reportarAlertaAhora(alerta, l, modo, true));
    }

    private void reportarAlertaAhora(
            RadarDetector.ResultadoAlerta alerta,
            Location l,
            String modo,
            boolean reintentarConRefresh
    ) {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String apiUrl = prefs.getString("apiUrl", "");
        String token = prefs.getString("accessToken", "");
        if (apiUrl.isEmpty() || token.isEmpty()) return;
        try {
            JSONObject body = new JSONObject();
            body.put("radarId", alerta.radar.id);
            body.put("radarNombre", alerta.radar.nombre);
            if (alerta.radar.ruta != null) body.put("radarRuta", alerta.radar.ruta);
            if (alerta.radar.velocidadMaxima != null) body.put("velocidadMaxima", alerta.radar.velocidadMaxima);
            body.put("distanciaMetros", Math.round(alerta.distanciaM));
            body.put("modoAlerta", modo);
            body.put("latitudChofer", l.getLatitude());
            body.put("longitudChofer", l.getLongitude());

            Respuesta r = post(apiUrl + "/radares/chofer/alerta", body.toString(), token);
            if (r.codigo == 401 && reintentarConRefresh && renovarSesion(prefs, apiUrl)) {
                reportarAlertaAhora(alerta, l, modo, false);
            }
        } catch (Exception e) {
            Log.d(TAG, "Error reportando alerta de radar en segundo plano: " + e.getMessage());
        }
    }

    private void detenerDesdeServicio() {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("activo", false).apply();
        handler.post(this::pararTodo);
    }

    private void pararTodo() {
        corriendo = false;
        handler.removeCallbacks(latido);
        if (client != null && callback != null) {
            try { client.removeLocationUpdates(callback); } catch (Exception ignored) {}
        }
        client = null;
        callback = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
        stopSelf();
    }

    // Al cerrar la app (deslizarla de recientes) el servicio sigue: no se hace nada acá a propósito
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        corriendo = false;
        if (instanciaActiva == this) {
            instanciaActiva = null;
        }
        handler.removeCallbacks(latido);
        if (client != null && callback != null) {
            try { client.removeLocationUpdates(callback); } catch (Exception ignored) {}
        }
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
            ttsListo = false;
        }
        red.shutdown();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
