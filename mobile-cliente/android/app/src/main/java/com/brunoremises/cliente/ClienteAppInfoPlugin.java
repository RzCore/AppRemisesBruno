package com.brunoremises.cliente;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Locale;

@CapacitorPlugin(
        name = "ClienteAppInfo",
        permissions = {
                @Permission(
                        alias = "ubicacion",
                        strings = {
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                        }
                ),
                @Permission(
                        alias = "notificaciones",
                        strings = {
                                Manifest.permission.POST_NOTIFICATIONS
                        }
                )
        }
)
public class ClienteAppInfoPlugin extends Plugin {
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
    protected void handleOnDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
            ttsListo = false;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void infoApp(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            PackageInfo pInfo = pm.getPackageInfo(pkg, 0);
            ret.put("version", pInfo.versionName != null ? pInfo.versionName : "1.0.0");
            long build = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pInfo.getLongVersionCode()
                    : pInfo.versionCode;
            ret.put("build", build);
        } catch (Exception e) {
            ret.put("version", "1.0.0");
            ret.put("build", 1);
        }
        call.resolve(ret);
    }

    private String obtenerEstadoUbicacion() {
        boolean fine = ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (fine || coarse) return "granted";
        PermissionState state = getPermissionState("ubicacion");
        if (state == PermissionState.DENIED) return "denied";
        return "prompt";
    }

    private String obtenerEstadoNotificaciones() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean post = ContextCompat.checkSelfPermission(
                    getContext(), Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            if (!post) {
                PermissionState state = getPermissionState("notificaciones");
                return state == PermissionState.DENIED ? "denied" : "default";
            }
        }
        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled()
                ? "granted"
                : "denied";
    }

    @PluginMethod
    public void estadoPermisos(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("gps", obtenerEstadoUbicacion());
        ret.put("notificaciones", obtenerEstadoNotificaciones());
        call.resolve(ret);
    }

    @PluginMethod
    public void solicitarPermisoUbicacion(PluginCall call) {
        if ("granted".equals(obtenerEstadoUbicacion())) {
            JSObject ret = new JSObject();
            ret.put("gps", "granted");
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("ubicacion", call, "ubicacionPermisoCallback");
    }

    @PermissionCallback
    private void ubicacionPermisoCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("gps", obtenerEstadoUbicacion());
        call.resolve(ret);
    }

    @PluginMethod
    public void solicitarPermisoNotificaciones(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if ("granted".equals(obtenerEstadoNotificaciones())) {
                JSObject ret = new JSObject();
                ret.put("notificaciones", "granted");
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("notificaciones", call, "notificacionesPermisoCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("notificaciones", obtenerEstadoNotificaciones());
        call.resolve(ret);
    }

    @PermissionCallback
    private void notificacionesPermisoCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("notificaciones", obtenerEstadoNotificaciones());
        call.resolve(ret);
    }

    @PluginMethod
    public void abrirAjustesApp(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void hablar(PluginCall call) {
        String texto = call.getString("texto", "");
        if (texto == null || texto.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        String mensaje = texto.trim();
        iniciarTtsSiHaceFalta(() -> {
            if (tts != null && ttsListo) {
                tts.speak(mensaje, TextToSpeech.QUEUE_FLUSH, null, "cliente_tts");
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
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }
}
