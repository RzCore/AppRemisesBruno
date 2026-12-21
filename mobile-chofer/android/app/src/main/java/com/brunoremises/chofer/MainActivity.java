package com.brunoremises.chofer;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.DownloadListener;
import android.webkit.WebSettings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int REQUEST_POST_NOTIFICATIONS_CODE = 1001;
    // Canal de la notificación fija del GPS en segundo plano (lo crea el plugin
    // @capacitor-community/background-geolocation con el nombre de su paquete Java).
    private static final String CANAL_GPS_SEGUNDO_PLANO = "com.equimaps.capacitor_background_geolocation";
    // Canal de los avisos de viajes que llegan por Firebase (el backend lo envía como channelId "viajes")
    private static final String CANAL_VIAJES = "viajes";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin propio del proyecto: debe registrarse antes de super.onCreate()
        registerPlugin(RastreoChoferPlugin.class);
        super.onCreate(savedInstanceState);

        // Los plugins se cargan dentro de super.onCreate(): recién ahora existe el canal del GPS
        minimizarNotificacionGps();
        crearCanalViajes();
        limitarZoomTextoWebView();
        configurarDescargasWebView();

        int darkBg = Color.parseColor("#060B16");
        getWindow().getDecorView().setBackgroundColor(darkBg);
        getWindow().setStatusBarColor(darkBg);
        getWindow().setNavigationBarColor(darkBg);

        WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQUEST_POST_NOTIFICATIONS_CODE
                );
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        limitarZoomTextoWebView();
    }

    /**
     * Evita que la configuración de "letra grande" del teléfono (130%–200%) rompa la interfaz
     * dentro del WebView, manteniendo un tope máximo legible del 110%.
     */
    private void limitarZoomTextoWebView() {
        try {
            if (getBridge() == null || getBridge().getWebView() == null) return;
            WebSettings settings = getBridge().getWebView().getSettings();
            if (settings != null && settings.getTextZoom() > 110) {
                settings.setTextZoom(110);
            }
        } catch (Exception ignored) {
            // Ignorar si el WebView aún no está disponible
        }
    }

    /**
     * Permite que enlaces de descarga (como el .apk de actualización) se abran en el navegador
     * del sistema para que Android gestione la descarga e instalación.
     */
    private void configurarDescargasWebView() {
        try {
            if (getBridge() == null || getBridge().getWebView() == null) return;
            getBridge().getWebView().setDownloadListener(new DownloadListener() {
                @Override
                public void onDownloadStart(
                        String url,
                        String userAgent,
                        String contentDisposition,
                        String mimetype,
                        long contentLength) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        startActivity(intent);
                    } catch (Exception ignored) {
                    }
                }
            });
        } catch (Exception ignored) {
        }
    }

    /**
     * Canal de importancia ALTA para los avisos de viajes nuevos: suena, vibra y aparece
     * arriba de la pantalla aunque el celular esté bloqueado.
     */
    private void crearCanalViajes() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            NotificationChannel canal = new NotificationChannel(
                    CANAL_VIAJES, "Viajes", NotificationManager.IMPORTANCE_HIGH);
            canal.setDescription("Avisos de viajes nuevos y asignados por la central");
            canal.enableVibration(true);
            canal.setVibrationPattern(new long[]{0, 300, 150, 300, 150, 400});
            canal.enableLights(true);
            canal.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(canal);
        } catch (Exception ignored) {
            // Sin canal propio Android usa el canal por defecto del plugin
        }
    }

    /**
     * Android exige una notificación visible mientras la app usa el GPS en segundo plano
     * (servicio en primer plano): no se puede quitar sin que el sistema corte la ubicación.
     * El plugin la crea con importancia DEFAULT (ícono arriba, al tope de la lista); acá se baja
     * a MIN para que quede silenciosa, colapsada y al final de las notificaciones.
     * Android solo permite BAJAR la importancia de un canal existente (y si el usuario no lo
     * modificó a mano), así que también aplica a celulares que ya tenían la app instalada.
     */
    private void minimizarNotificacionGps() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            NotificationChannel actual = manager.getNotificationChannel(CANAL_GPS_SEGUNDO_PLANO);
            CharSequence nombre = actual != null ? actual.getName() : "Ubicación en turno activo";
            NotificationChannel canal = new NotificationChannel(
                    CANAL_GPS_SEGUNDO_PLANO, nombre, NotificationManager.IMPORTANCE_MIN);
            canal.setShowBadge(false);
            canal.enableLights(false);
            canal.enableVibration(false);
            canal.setSound(null, null);
            manager.createNotificationChannel(canal);
        } catch (Exception ignored) {
            // Si falla, la notificación queda como la crea el plugin: no afecta al GPS
        }
    }
}
