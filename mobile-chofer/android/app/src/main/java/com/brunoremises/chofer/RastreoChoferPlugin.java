package com.brunoremises.chofer;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.speech.tts.TextToSpeech;

import android.Manifest;

import java.util.Locale;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Puente entre la página del chofer y RastreoService.
 *
 * - iniciar({ apiUrl, accessToken, refreshToken }): guarda la sesión y arranca el rastreo
 *   (al conectarse el chofer). Llamarlo otra vez solo actualiza la sesión.
 * - detener(): al desconectarse o cerrar sesión.
 * - estado(): { activo }.
 * - infoApp(): { version, build } de la APK instalada (desde 1.0.5), para "Sobre la app".
 * - Evento 'ubicacion' ({ latitude, longitude, accuracy, speed }) mientras la página está abierta,
 *   para la lógica del viaje en curso (espera, distancia, etc.).
 */
@CapacitorPlugin(
        name = "RastreoChofer",
        permissions = {
                @Permission(
                        alias = "location",
                        strings = {
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                        }
                )
        }
)
public class RastreoChoferPlugin extends Plugin {
    private TextToSpeech tts;
    private boolean ttsListo = false;

    private void iniciarTtsSiHaceFalta(Runnable alEstarListo) {
        if (tts != null && ttsListo) {
            if (alEstarListo != null) alEstarListo.run();
            return;
        }
        if (tts == null) {
            tts = new TextToSpeech(getContext().getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    int res = tts.setLanguage(new Locale("es", "AR"));
                    if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                        tts.setLanguage(new Locale("es"));
                    }
                    ttsListo = true;
                    if (alEstarListo != null) alEstarListo.run();
                }
            });
        }
    }

    @Override
    public void load() {
        RastreoService.appEnPrimerPlano = true;
        RastreoService.escucha = location -> {
            JSObject ret = new JSObject();
            ret.put("latitude", location.getLatitude());
            ret.put("longitude", location.getLongitude());
            ret.put("accuracy", location.hasAccuracy() ? location.getAccuracy() : null);
            ret.put("speed", location.hasSpeed() ? location.getSpeed() : null);
            ret.put("bearing", location.hasBearing() ? location.getBearing() : null);
            notifyListeners("ubicacion", ret);
        };
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        RastreoService.appEnPrimerPlano = true;
    }

    @Override
    protected void handleOnPause() {
        RastreoService.appEnPrimerPlano = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        // La página se va (app cerrada); el servicio sigue enviando por su cuenta
        RastreoService.appEnPrimerPlano = false;
        RastreoService.escucha = null;
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
            ttsListo = false;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void iniciar(PluginCall call) {
        String apiUrl = call.getString("apiUrl", "");
        String accessToken = call.getString("accessToken", "");
        String refreshToken = call.getString("refreshToken", "");
        if (apiUrl == null || apiUrl.isEmpty() || accessToken == null || accessToken.isEmpty()) {
            call.reject("Faltan apiUrl o accessToken");
            return;
        }
        // Android 14 no deja iniciar un servicio de ubicación sin el permiso: pedirlo primero
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "permisoUbicacion");
            return;
        }
        arrancar(call, apiUrl, accessToken, refreshToken);
    }

    @PermissionCallback
    private void permisoUbicacion(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("Permiso de ubicación denegado");
            return;
        }
        arrancar(
                call,
                call.getString("apiUrl", ""),
                call.getString("accessToken", ""),
                call.getString("refreshToken", "")
        );
    }

    private void arrancar(PluginCall call, String apiUrl, String accessToken, String refreshToken) {
        Context ctx = getContext();
        SharedPreferences.Editor ed = ctx.getSharedPreferences(RastreoService.PREFS, Context.MODE_PRIVATE).edit();
        ed.putString("apiUrl", apiUrl.replaceAll("/+$", ""));
        ed.putString("accessToken", accessToken);
        if (refreshToken != null && !refreshToken.isEmpty()) {
            ed.putString("refreshToken", refreshToken);
        }
        ed.putBoolean("activo", true);
        ed.apply();

        try {
            RastreoService.iniciar(ctx);
        } catch (Exception e) {
            call.reject("No se pudo iniciar el rastreo: " + e.getMessage());
            return;
        }
        JSObject ret = new JSObject();
        ret.put("activo", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void detener(PluginCall call) {
        RastreoService.detener(getContext());
        JSObject ret = new JSObject();
        ret.put("activo", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void estado(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("activo", RastreoService.corriendo);
        call.resolve(ret);
    }

    @PluginMethod
    public void infoApp(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long build = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
            JSObject ret = new JSObject();
            ret.put("version", info.versionName);
            ret.put("build", build);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo leer la versión de la app: " + e.getMessage());
        }
    }

    @PluginMethod
    public void hablar(PluginCall call) {
        String texto = call.getString("texto", "");
        if (texto == null || texto.trim().isEmpty()) {
            call.resolve();
            return;
        }
        String mensaje = texto.trim();
        iniciarTtsSiHaceFalta(() -> {
            if (tts != null && ttsListo) {
                tts.speak(mensaje, TextToSpeech.QUEUE_FLUSH, null, "radar_tts");
            }
        });
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void callar(PluginCall call) {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void configurarRadares(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(RastreoService.PREFS, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();

        if (call.hasOption("habilitado")) {
            ed.putBoolean(RastreoService.PREF_RADARES_HABILITADO, Boolean.TRUE.equals(call.getBoolean("habilitado", false)));
        }
        if (call.hasOption("modo")) {
            String modo = call.getString("modo", "ambos");
            if (modo != null) {
                ed.putString(RastreoService.PREF_RADARES_MODO, modo);
            }
        }
        if (call.hasOption("radares")) {
            JSArray arr = call.getArray("radares");
            if (arr != null) {
                ed.putString(RastreoService.PREF_RADARES_JSON, arr.toString());
                ed.putLong(RastreoService.PREF_RADARES_SYNC_AT, System.currentTimeMillis());
            }
        }
        ed.apply();
        RastreoService.recargarConfigRadares();
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void registrarAlertaRadar(PluginCall call) {
        String radarId = call.getString("radarId", "");
        if (radarId != null && !radarId.isEmpty()) {
            RastreoService.registrarAlertaDesdeWeb(radarId);
        }
        call.resolve();
    }
}
