package com.brunoremises.cliente;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClienteAppInfoPlugin.class);
        super.onCreate(savedInstanceState);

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

        limitarZoomTextoWebView();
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
}
