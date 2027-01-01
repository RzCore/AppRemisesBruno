package com.brunoremises.chofer;

import android.location.Location;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Detector nativo de radares en segundo plano.
 * Replica la lógica de frontend-interno/lib/radarFilter.ts y useRadaresChofer.ts
 * para que las alertas funcionen con la app minimizada o cerrada.
 */
public class RadarDetector {
    static final double RADIO_ALERTA_M = 600.0;
    static final double RADIO_SALIDA_M = 720.0;
    static final long COOLDOWN_RADAR_MS = 90_000L;

    private static final double MAX_DIFF_RUMBO_DEG = 45.0;
    private static final double CONO_ADELANTE_DEG = 25.0;
    private static final double DISTANCIA_GUARDA_PROXIMIDAD_M = 35.0;
    private static final double VEL_MINIMA_HEADING_KMH = 8.0;
    private static final double VEL_AUTOPISTA_KMH = 75.0;
    private static final int MAXSPEED_CALLE_BAJA = 40;
    private static final int VENTANA_VELOCIDAD_SIZE = 3;
    private static final long VENTANA_VELOCIDAD_MAX_AGE_MS = 12_000L;
    private static final double FALLBACK_MIN_DELTA_M = 15.0;

    private static final Set<String> HIGHWAYS_INCOMPATIBLES_AUTOPISTA = new HashSet<>(
            Arrays.asList("residential", "living_street", "service", "unclassified")
    );

    public static class RadarItem {
        public final String id;
        public final String nombre;
        public final String ruta;
        public final double latitud;
        public final double longitud;
        public final Integer velocidadMaxima;
        public final double[] headings;
        public final String highwayType;

        RadarItem(
                String id,
                String nombre,
                String ruta,
                double latitud,
                double longitud,
                Integer velocidadMaxima,
                double[] headings,
                String highwayType
        ) {
            this.id = id;
            this.nombre = nombre;
            this.ruta = ruta;
            this.latitud = latitud;
            this.longitud = longitud;
            this.velocidadMaxima = velocidadMaxima;
            this.headings = headings;
            this.highwayType = highwayType;
        }
    }

    public static class ResultadoAlerta {
        public final RadarItem radar;
        public final double distanciaM;

        ResultadoAlerta(RadarItem radar, double distanciaM) {
            this.radar = radar;
            this.distanciaM = distanciaM;
        }
    }

    private static class SpeedSample {
        final double kmh;
        final long timeMs;

        SpeedSample(double kmh, long timeMs) {
            this.kmh = kmh;
            this.timeMs = timeMs;
        }
    }

    private volatile List<RadarItem> radares = new ArrayList<>();
    private final Map<String, Long> ultimoAviso = new HashMap<>();
    private final List<SpeedSample> speedWindow = new ArrayList<>();
    private double prevLat = Double.NaN;
    private double prevLon = Double.NaN;
    private long prevTimeMs = 0;
    private Double fallbackHeading = null;

    public synchronized void cargarDesdeJson(String jsonArrayStr) {
        List<RadarItem> nueva = new ArrayList<>();
        if (jsonArrayStr == null || jsonArrayStr.trim().isEmpty()) {
            this.radares = nueva;
            return;
        }
        try {
            JSONArray arr = new JSONArray(jsonArrayStr);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", "").trim();
                double lat = obj.optDouble("latitud", Double.NaN);
                double lon = obj.optDouble("longitud", Double.NaN);
                if (id.isEmpty() || Double.isNaN(lat) || Double.isNaN(lon)) continue;

                String nombre = obj.optString("nombre", "Radar");
                String ruta = obj.isNull("ruta") ? null : obj.optString("ruta", null);
                Integer velMax = obj.isNull("velocidadMaxima") ? null : obj.optInt("velocidadMaxima");
                String highwayType = obj.isNull("highwayType") ? null : obj.optString("highwayType", null);

                double[] headings = new double[0];
                JSONArray hArr = obj.optJSONArray("headings");
                if (hArr != null && hArr.length() > 0) {
                    headings = new double[hArr.length()];
                    for (int j = 0; j < hArr.length(); j++) {
                        headings[j] = hArr.optDouble(j, 0.0);
                    }
                }

                nueva.add(new RadarItem(id, nombre, ruta, lat, lon, velMax, headings, highwayType));
            }
        } catch (Exception ignored) {
            return;
        }
        this.radares = nueva;
    }

    public synchronized boolean tieneRadares() {
        return !radares.isEmpty();
    }

    public synchronized void registrarAvisoExterno(String radarId, long ahoraMs) {
        if (radarId != null && !radarId.isEmpty()) {
            ultimoAviso.put(radarId, ahoraMs);
        }
    }

    public synchronized ResultadoAlerta evaluar(Location l, long ahoraMs, boolean soloActualizarEstado) {
        if (l == null || radares.isEmpty()) return null;

        double lat = l.getLatitude();
        double lon = l.getLongitude();

        Double headingResuelto = l.hasBearing() ? parsearHeadingValido((double) l.getBearing()) : null;
        Double velKmhResuelta = l.hasSpeed() ? convertirMsAKmh((double) l.getSpeed()) : null;

        if (Double.isNaN(prevLat) || ahoraMs - prevTimeMs > 60_000L) {
            prevLat = lat;
            prevLon = lon;
            prevTimeMs = ahoraMs;
        } else {
            double distDeltaM = distanciaMetros(prevLat, prevLon, lat, lon);
            if (distDeltaM >= FALLBACK_MIN_DELTA_M) {
                double dtSec = Math.max(0.5, (ahoraMs - prevTimeMs) / 1000.0);
                double calcBearing = calcularBearing(prevLat, prevLon, lat, lon);
                double calcVelKmh = (distDeltaM / 1000.0 / dtSec) * 3600.0;
                fallbackHeading = calcBearing;
                if (headingResuelto == null) {
                    headingResuelto = calcBearing;
                }
                if (velKmhResuelta == null && calcVelKmh <= 200.0) {
                    velKmhResuelta = calcVelKmh;
                }
                prevLat = lat;
                prevLon = lon;
                prevTimeMs = ahoraMs;
            } else if (headingResuelto == null) {
                headingResuelto = fallbackHeading;
            }
        }

        Double promedioKmh = actualizarVentanaVelocidad(velKmhResuelta, ahoraMs);
        if (soloActualizarEstado) {
            return null;
        }

        RadarItem mejorRadar = null;
        double mejorDist = Double.MAX_VALUE;

        for (RadarItem r : radares) {
            double dist = distanciaMetros(lat, lon, r.latitud, r.longitud);
            if (dist > RADIO_SALIDA_M) continue;

            Double velParaHeading = velKmhResuelta != null ? velKmhResuelta : promedioKmh;
            boolean headingConfiable = headingResuelto != null
                    && (velParaHeading == null || velParaHeading >= VEL_MINIMA_HEADING_KMH);

            if (headingConfiable && r.headings != null && r.headings.length > 0) {
                boolean coincide = false;
                for (double h : r.headings) {
                    if (diferenciaAngular(headingResuelto, h) <= MAX_DIFF_RUMBO_DEG) {
                        coincide = true;
                        break;
                    }
                }
                if (!coincide) continue;
            }

            if (headingConfiable && dist >= DISTANCIA_GUARDA_PROXIMIDAD_M) {
                double azimutHaciaRadar = calcularBearing(lat, lon, r.latitud, r.longitud);
                if (diferenciaAngular(headingResuelto, azimutHaciaRadar) > CONO_ADELANTE_DEG) {
                    continue;
                }
            }

            Double velSostenida = promedioKmh != null ? promedioKmh : velKmhResuelta;
            if (velSostenida != null && velSostenida >= VEL_AUTOPISTA_KMH) {
                boolean esMaxspeedBajo = r.velocidadMaxima != null && r.velocidadMaxima <= MAXSPEED_CALLE_BAJA;
                boolean esViaIncompatible = r.highwayType != null
                        && HIGHWAYS_INCOMPATIBLES_AUTOPISTA.contains(r.highwayType);
                if (esMaxspeedBajo || esViaIncompatible) {
                    continue;
                }
            }

            if (dist < mejorDist) {
                mejorDist = dist;
                mejorRadar = r;
            }
        }

        if (mejorRadar == null || mejorDist > RADIO_ALERTA_M) {
            return null;
        }

        Long ultimo = ultimoAviso.get(mejorRadar.id);
        if (ultimo != null && (ahoraMs - ultimo) < COOLDOWN_RADAR_MS) {
            return null;
        }

        ultimoAviso.put(mejorRadar.id, ahoraMs);
        return new ResultadoAlerta(mejorRadar, mejorDist);
    }

    private Double actualizarVentanaVelocidad(Double nuevaVelKmh, long ahoraMs) {
        Iterator<SpeedSample> it = speedWindow.iterator();
        while (it.hasNext()) {
            if (ahoraMs - it.next().timeMs > VENTANA_VELOCIDAD_MAX_AGE_MS) {
                it.remove();
            }
        }
        if (nuevaVelKmh != null && !Double.isNaN(nuevaVelKmh) && !Double.isInfinite(nuevaVelKmh) && nuevaVelKmh >= 0) {
            speedWindow.add(new SpeedSample(nuevaVelKmh, ahoraMs));
            while (speedWindow.size() > VENTANA_VELOCIDAD_SIZE) {
                speedWindow.remove(0);
            }
        }
        if (speedWindow.isEmpty()) return null;
        double suma = 0;
        for (SpeedSample s : speedWindow) suma += s.kmh;
        return suma / speedWindow.size();
    }

    private static Double parsearHeadingValido(Double heading) {
        if (heading == null || Double.isNaN(heading) || Double.isInfinite(heading) || heading < 0 || heading > 360) {
            return null;
        }
        return heading % 360.0;
    }

    private static Double convertirMsAKmh(Double speedMs) {
        if (speedMs == null || Double.isNaN(speedMs) || Double.isInfinite(speedMs) || speedMs < 0) {
            return null;
        }
        double kmh = speedMs * 3.6;
        return kmh <= 250.0 ? kmh : null;
    }

    static double distanciaMetros(double lat1, double lon1, double lat2, double lon2) {
        final double R = 6371000.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.pow(Math.sin(dLat / 2.0), 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.pow(Math.sin(dLon / 2.0), 2);
        return R * 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
    }

    private static double calcularBearing(double lat1, double lon1, double lat2, double lon2) {
        double phi1 = Math.toRadians(lat1);
        double phi2 = Math.toRadians(lat2);
        double dLon = Math.toRadians(lon2 - lon1);
        double y = Math.sin(dLon) * Math.cos(phi2);
        double x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
        double deg = Math.toDegrees(Math.atan2(y, x));
        return ((deg % 360.0) + 360.0) % 360.0;
    }

    private static double diferenciaAngular(double a, double b) {
        double normA = ((a % 360.0) + 360.0) % 360.0;
        double normB = ((b % 360.0) + 360.0) % 360.0;
        double diff = Math.abs(normA - normB);
        return Math.min(diff, 360.0 - diff);
    }
}
