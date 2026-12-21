package com.brunoremises.cliente;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "ClienteBiometria")
public class ClienteBiometriaPlugin extends Plugin {
    private static final String PREFS_NAME = "cliente_biometria_prefs";
    private static final String KEY_ALIAS = "remises_bruno_cliente_bio_key";
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";

    private boolean puedeAutenticar() {
        BiometricManager bm = BiometricManager.from(getContext());
        int res = bm.canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG
                        | BiometricManager.Authenticators.BIOMETRIC_WEAK);
        return res == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String normalizarDni(String dni) {
        if (dni == null) return "";
        return dni.replaceAll("\\D", "");
    }

    private SecretKey obtenerOCrearClave() throws Exception {
        KeyStore ks = KeyStore.getInstance(KEYSTORE_PROVIDER);
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator keyGenerator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        keyGenerator.init(spec);
        return keyGenerator.generateKey();
    }

    private String cifrar(String texto) throws Exception {
        SecretKey key = obtenerOCrearClave();
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(texto.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(iv, Base64.NO_WRAP)
                + ":"
                + Base64.encodeToString(encrypted, Base64.NO_WRAP);
    }

    private String descifrar(String payload) throws Exception {
        String[] parts = payload.split(":", 2);
        if (parts.length != 2) throw new IllegalArgumentException("Formato inválido");
        byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(parts[1], Base64.NO_WRAP);
        SecretKey key = obtenerOCrearClave();
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
        byte[] decrypted = cipher.doFinal(encrypted);
        return new String(decrypted, StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void disponible(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("disponible", puedeAutenticar());
        call.resolve(ret);
    }

    @PluginMethod
    public void estado(PluginCall call) {
        String dni = normalizarDni(call.getString("dni"));
        boolean disponible = puedeAutenticar();
        boolean activa = false;
        if (!dni.isEmpty()) {
            activa = getPrefs().contains("cred_" + dni);
        }
        JSObject ret = new JSObject();
        ret.put("disponible", disponible);
        ret.put("activa", disponible && activa);
        call.resolve(ret);
    }

    @PluginMethod
    public void activar(PluginCall call) {
        String dni = normalizarDni(call.getString("dni"));
        String pin = call.getString("pin");
        if (dni.isEmpty() || pin == null || pin.trim().length() < 4) {
            call.reject("DNI o PIN inválido");
            return;
        }
        if (!puedeAutenticar()) {
            call.reject("Este celular no tiene biometría configurada");
            return;
        }

        getActivity().runOnUiThread(() -> {
            BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle("Activar ingreso con huella")
                    .setSubtitle("Confirmá tu identidad para ingresar más rápido")
                    .setNegativeButtonText("Cancelar")
                    .build();

            BiometricPrompt prompt = new BiometricPrompt(
                    getActivity(),
                    ContextCompat.getMainExecutor(getContext()),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(
                                @NonNull BiometricPrompt.AuthenticationResult result) {
                            try {
                                String cifrado = cifrar(pin.trim());
                                getPrefs().edit().putString("cred_" + dni, cifrado).apply();
                                JSObject ret = new JSObject();
                                ret.put("ok", true);
                                call.resolve(ret);
                            } catch (Exception e) {
                                call.reject("No se pudo guardar la credencial biométrica");
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            call.reject(errString.toString());
                        }

                        @Override
                        public void onAuthenticationFailed() {
                            // El usuario puede reintentar en el diálogo del sistema
                        }
                    });
            prompt.authenticate(promptInfo);
        });
    }

    @PluginMethod
    public void autenticar(PluginCall call) {
        String dni = normalizarDni(call.getString("dni"));
        if (dni.isEmpty()) {
            call.reject("DNI requerido");
            return;
        }
        String cifrado = getPrefs().getString("cred_" + dni, null);
        if (cifrado == null) {
            call.reject("No hay huella activada para este DNI en este celular");
            return;
        }
        if (!puedeAutenticar()) {
            call.reject("Biometría no disponible");
            return;
        }

        getActivity().runOnUiThread(() -> {
            BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle("Ingresar con huella")
                    .setSubtitle("Tocá el sensor para entrar a Remises Bruno")
                    .setNegativeButtonText("Usar PIN")
                    .build();

            BiometricPrompt prompt = new BiometricPrompt(
                    getActivity(),
                    ContextCompat.getMainExecutor(getContext()),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(
                                @NonNull BiometricPrompt.AuthenticationResult result) {
                            try {
                                String pin = descifrar(cifrado);
                                JSObject ret = new JSObject();
                                ret.put("ok", true);
                                ret.put("dni", dni);
                                ret.put("pin", pin);
                                call.resolve(ret);
                            } catch (Exception e) {
                                getPrefs().edit().remove("cred_" + dni).apply();
                                call.reject("La credencial guardada expiró, ingresá con tu PIN");
                            }
                        }

                        @Override
                        public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                            call.reject(errString.toString());
                        }

                        @Override
                        public void onAuthenticationFailed() {
                            // El usuario puede reintentar
                        }
                    });
            prompt.authenticate(promptInfo);
        });
    }

    @PluginMethod
    public void quitar(PluginCall call) {
        String dni = normalizarDni(call.getString("dni"));
        if (!dni.isEmpty()) {
            getPrefs().edit().remove("cred_" + dni).apply();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }
}
