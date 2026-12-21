package com.brunoremises.cliente;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

@CapacitorPlugin(name = "ClienteAppInfo")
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
