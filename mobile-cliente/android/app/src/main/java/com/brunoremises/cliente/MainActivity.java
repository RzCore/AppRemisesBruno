package com.brunoremises.cliente;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClienteAppInfoPlugin.class);
        registerPlugin(ClienteBiometriaPlugin.class);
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
        configurarBotonRetroceso();
    }

    /**
     * Al presionar el botón de retroceso de Android, navega hacia atrás en el historial
     * del WebView cuando sea posible, en lugar de cerrar la aplicación de inmediato.
     */
    private void configurarBotonRetroceso() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
                setEnabled(true);
            }
        });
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
