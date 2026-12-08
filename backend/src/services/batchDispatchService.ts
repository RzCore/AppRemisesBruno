import { isChoferConectadoEnApp } from '../lib/socket';
import { limiteViajeVigente } from '../lib/viajesAsignados';
import { prisma } from '../lib/prisma';
import { getIO } from '../lib/socket';
import { esParBloqueado, obtenerBloqueosActivosRemiseria } from '../lib/blockingUtils';

export interface BatchMatch {
  viajeId: string;
  viaje: {
    id: string;
    origen: string;
    destino: string;
    clienteNombre?: string | null;
    clienteTelefono?: string | null;
    fecha: Date;
    precio: number;
    tiempoEsperaMinutos: number;
    preferenciaSexoChofer?: string;
    conMascota?: boolean;
    conSillaRuedas?: boolean;
  };
  choferId: string;
  chofer: {
    id: string;
    nombre: string;
    apellido: string;
    telefono: string;
    sexo?: string;
    aceptaMascotas?: boolean;
    aceptaSillaRuedas?: boolean;
    numeroChofer?: string;
    recaudadoHoy?: number;
    viajesHoy?: number;
    minutosEsperandoTurno?: number;
  };
  vehiculoId: string | null;
  vehiculo: {
    id: string;
    patente: string;
    marca: string;
    modelo: string;
  } | null;
  distanciaKm: number;
  etaMinutos: number;
}

export interface BatchOptimizationResult {
  success: boolean;
  totalViajesPendientes: number;
  totalChoferesDisponibles: number;
  matches: BatchMatch[];
  tiempoTotalOptimoMinutos: number;
  tiempoTotalGreedyMinutos: number;
  ahorroTotalMinutos: number;
  porcentajeMejora: number;
  mensaje: string;
}

/**
 * Fórmula de Haversine para calcular distancia esférica en km
 */
function calcularDistanciaHaversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Radio de la Tierra en km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Extrae lat/lng de un string como "-34.6037,-58.3816" o JSON
 */
function parsearCoordenadas(origenDetallado?: string | null): { lat: number; lng: number } | null {
  if (!origenDetallado) return null;
  try {
    if (origenDetallado.startsWith('{')) {
      const obj = JSON.parse(origenDetallado);
      if (obj.lat && obj.lng) return { lat: parseFloat(obj.lat), lng: parseFloat(obj.lng) };
    }
    const parts = origenDetallado.split(',');
    if (parts.length >= 2) {
      const lat = parseFloat(parts[0].trim());
      const lng = parseFloat(parts[1].trim());
      if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
    }
  } catch (e) {
    // ignorar error de parseo
  }
  return null;
}

/**
 * Algoritmo Húngaro (Kuhn-Munkres) O(n^3)
 * Encuentra el emparejamiento bipartito de costo mínimo global
 */
function algoritmoHungaro(costMatrix: number[][]): number[] {
  const n = costMatrix.length;
  if (n === 0) return [];
  const m = costMatrix[0].length;
  if (m === 0) return Array(n).fill(-1);

  const dim = Math.max(n, m);
  const cost = Array.from({ length: dim + 1 }, () => Array(dim + 1).fill(0));

  for (let i = 0; i < dim; i++) {
    for (let j = 0; j < dim; j++) {
      if (i < n && j < m) {
        cost[i + 1][j + 1] = costMatrix[i][j];
      } else {
        cost[i + 1][j + 1] = 1e9;
      }
    }
  }

  const u = Array(dim + 1).fill(0);
  const v = Array(dim + 1).fill(0);
  const p = Array(dim + 1).fill(0);
  const way = Array(dim + 1).fill(0);

  for (let i = 1; i <= dim; ++i) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(dim + 1).fill(Infinity);
    const used = Array(dim + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= dim; ++j) {
        if (!used[j]) {
          const cur = cost[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= dim; ++j) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = Array(n).fill(-1);
  for (let j = 1; j <= m; ++j) {
    const row = p[j] - 1;
    if (row >= 0 && row < n && cost[row + 1][j] < 1e8) {
      assignment[row] = j - 1;
    }
  }
  return assignment;
}

export const batchDispatchService = {
  /**
   * Calcula la optimización por lotes entre viajes pendientes y choferes libres
   */
  async calcularLoteOptimo(remiseriaId: string): Promise<BatchOptimizationResult> {
    const ahora = new Date();

    const bloqueosActivos = await obtenerBloqueosActivosRemiseria(remiseriaId);

    // 1. Obtener viajes pendientes normales de la remisería (excluir viajes programados de ART y mandados de asignación manual)
    const viajesPendientes = await prisma.viaje.findMany({
      where: {
        remiseriaId,
        estado: 'PENDIENTE',
        choferId: null,
        artEmpresaId: null,
        tipoServicio: { not: 'MANDADO' },
        // Los programados para más adelante entran al despacho recién en su ventana de activación
        fecha: { lte: limiteViajeVigente() }
      },
      include: {
        cliente: true
      },
      orderBy: {
        createdAt: 'asc'
      }
    });

    // 2. Obtener choferes activos y online (sin fotoUrl base64 para no transferir MB cada 15s)
    const choferesActivos = await prisma.chofer.findMany({
      where: {
        remiseriaId,
        estado: 'ACTIVO',
        isOnline: true
      },
      omit: { fotoUrl: true },
      include: {
        vehiculo: true
      }
    });

    // 3. Filtrar choferes que ya tienen un viaje activo o una oferta pendiente de aceptación
    // (excluir viajes programados de ART que aún no comenzaron)
    const viajesActivosChoferes = await prisma.viaje.findMany({
      where: {
        remiseriaId,
        choferId: { not: null },
        OR: [
          { estado: { in: ['EN_CAMINO', 'EN_CURSO'] } },
          // Oferta del despacho esperando respuesta (las asignaciones directas de la central quedan
          // en cola y NO ocupan al chofer: puede tomar otros viajes mientras decide)
          { estado: 'PENDIENTE', artEmpresaId: null, ofertaDirectaEn: null },
          // Viaje aceptado que ya es "para ahora" (los programados no lo ocupan hasta su ventana)
          { estado: 'ACEPTADO', artEmpresaId: null, fecha: { lte: limiteViajeVigente() } }
        ]
      },
      select: { id: true, choferId: true, estado: true, destinoDetallado: true, artEmpresaId: true }
    });

    const choferesOcupadosIds = new Set(viajesActivosChoferes.map((v) => v.choferId));

    // Choferes "fantasma": figuran en línea en la base (cerraron la app o apagaron el celular sin
    // desconectarse) pero no responden. Ofrecerles un viaje lo deja trabado 25 s por oferta.
    // Se considera alcanzable si tiene la app conectada al servidor o mandó GPS hace poco.
    const GPS_RECIENTE_MS = 15 * 60 * 1000;
    const esAlcanzable = (c: (typeof choferesActivos)[number]) => {
      if (isChoferConectadoEnApp(c.id)) return true;
      const ultima = c.vehiculo?.ultimaUbicacion ? new Date(c.vehiculo.ultimaUbicacion).getTime() : 0;
      return ahora.getTime() - ultima < GPS_RECIENTE_MS;
    };
    
    // Filtrar choferes disponibles: deben estar online, sin viaje en curso y NO estar en pausa (almuerzo/baño)
    const choferesDisponibles = choferesActivos.filter((c) => {
      if (choferesOcupadosIds.has(c.id)) return false;
      if (!esAlcanzable(c)) return false;
      if (c.observaciones && c.observaciones.startsWith('{')) {
        try {
          const obs = JSON.parse(c.observaciones);
          if (obs.enPausa === true) return false;
        } catch {
          // ignore
        }
      }
      return true;
    });

    // Si no hay viajes pendientes, retornar vacío
    if (viajesPendientes.length === 0) {
      return {
        success: true,
        totalViajesPendientes: 0,
        totalChoferesDisponibles: choferesDisponibles.length,
        matches: [],
        tiempoTotalOptimoMinutos: 0,
        tiempoTotalGreedyMinutos: 0,
        ahorroTotalMinutos: 0,
        porcentajeMejora: 0,
        mensaje: 'No hay viajes pendientes por asignar'
      };
    }

    // Si NO hay choferes libres, evaluar DESPACHO ENCADENADO (Back-to-Back):
    // Choferes en viaje EN_CURSO sin otro viaje ACEPTADO/PENDIENTE en cola cuyo destino quede cerca del nuevo pedido
    if (choferesDisponibles.length === 0) {
      const choferConViajeEnColaSet = new Set(
        viajesActivosChoferes
          .filter((v) => (v.estado === 'ACEPTADO' || v.estado === 'PENDIENTE') && !v.artEmpresaId && v.choferId)
          .map((v) => v.choferId as string)
      );
      const viajeEnCursoPorChofer = new Map<string, { destinoDetallado: string | null }>();
      for (const v of viajesActivosChoferes) {
        if (v.estado === 'EN_CURSO' && v.choferId) {
          viajeEnCursoPorChofer.set(v.choferId, { destinoDetallado: v.destinoDetallado });
        }
      }

      const choferesEncadenables = choferesActivos.filter((c) => {
        if (!viajeEnCursoPorChofer.has(c.id)) return false;
        if (!esAlcanzable(c)) return false;
        if (choferConViajeEnColaSet.has(c.id)) return false;
        if (c.observaciones && c.observaciones.startsWith('{')) {
          try {
            const obs = JSON.parse(c.observaciones);
            if (obs.enPausa === true) return false;
          } catch {
            // ignore
          }
        }
        const destStr = viajeEnCursoPorChofer.get(c.id)?.destinoDetallado;
        return Boolean(parsearCoordenadas(destStr));
      });

      if (choferesEncadenables.length === 0) {
        return {
          success: true,
          totalViajesPendientes: viajesPendientes.length,
          totalChoferesDisponibles: 0,
          matches: [],
          tiempoTotalOptimoMinutos: 0,
          tiempoTotalGreedyMinutos: 0,
          ahorroTotalMinutos: 0,
          porcentajeMejora: 0,
          mensaje: 'No hay choferes disponibles u online en este momento (algunos pueden estar en pausa/almuerzo)'
        };
      }

      const fallbackLatEnc = -34.8957;
      const fallbackLngEnc = -60.0189;
      const MAX_RESTANTE_KM = 2.0; // Máx 2 km restantes para terminar el viaje actual
      const MAX_DESTINO_A_ORIGEN_KM = 1.5; // Máx 1.5 km entre destino actual y nuevo pasajero

      const encCostMatrix: number[][] = [];
      const encEtaMatrix: number[][] = [];
      const encDistMatrix: number[][] = [];

      for (let i = 0; i < choferesEncadenables.length; i++) {
        encCostMatrix[i] = [];
        encEtaMatrix[i] = [];
        encDistMatrix[i] = [];
        const chofer = choferesEncadenables[i];
        const cLat = chofer.vehiculo?.latitud || fallbackLatEnc;
        const cLng = chofer.vehiculo?.longitud || fallbackLngEnc;
        const destCoords = parsearCoordenadas(viajeEnCursoPorChofer.get(chofer.id)?.destinoDetallado)!;
        const distRestanteKm = calcularDistanciaHaversine(cLat, cLng, destCoords.lat, destCoords.lng);

        for (let j = 0; j < viajesPendientes.length; j++) {
          const viaje = viajesPendientes[j];
          const origenCoords = parsearCoordenadas(viaje.origenDetallado);
          const prefSexo = (viaje.preferenciaSexoChofer || 'INDISTINTO').toUpperCase();
          const sexoChofer = (chofer.sexo || 'MASCULINO').toUpperCase();
          const parBloqueado = esParBloqueado(
            bloqueosActivos,
            chofer.id,
            viaje.clienteId,
            viaje.clienteTelefono || viaje.cliente?.telefono
          );
          const cumpleRequisitos =
            !parBloqueado &&
            (prefSexo === 'INDISTINTO' || prefSexo === sexoChofer) &&
            (!viaje.conMascota || Boolean(chofer.aceptaMascotas)) &&
            (!viaje.conSillaRuedas || Boolean(chofer.aceptaSillaRuedas));

          if (!origenCoords || !cumpleRequisitos || distRestanteKm > MAX_RESTANTE_KM) {
            encCostMatrix[i][j] = 1e9;
            encEtaMatrix[i][j] = 999;
            encDistMatrix[i][j] = 999;
            continue;
          }

          const distDestinoOrigenKm = calcularDistanciaHaversine(
            destCoords.lat,
            destCoords.lng,
            origenCoords.lat,
            origenCoords.lng
          );

          if (distDestinoOrigenKm > MAX_DESTINO_A_ORIGEN_KM) {
            encCostMatrix[i][j] = 1e9;
            encEtaMatrix[i][j] = 999;
            encDistMatrix[i][j] = 999;
            continue;
          }

          const distTotalKm = Math.round((distRestanteKm + distDestinoOrigenKm) * 10) / 10;
          const etaTotalMin = Math.max(2, Math.round(((Math.max(0.5, distTotalKm) * 1.3) / 28) * 60));
          encCostMatrix[i][j] = etaTotalMin;
          encEtaMatrix[i][j] = etaTotalMin;
          encDistMatrix[i][j] = distTotalKm;
        }
      }

      const asignacionEnc = algoritmoHungaro(encCostMatrix);
      const encMatches: BatchMatch[] = [];
      let totalEtaEnc = 0;

      for (let i = 0; i < choferesEncadenables.length; i++) {
        const j = asignacionEnc[i];
        if (j !== undefined && j >= 0 && j < viajesPendientes.length && encCostMatrix[i][j] < 1e8) {
          const viaje = viajesPendientes[j];
          const chofer = choferesEncadenables[i];
          const etaMin = encEtaMatrix[i][j];
          totalEtaEnc += etaMin;
          const minutosEspera = Math.max(
            0,
            Math.floor((ahora.getTime() - new Date(viaje.createdAt).getTime()) / (1000 * 60))
          );
          encMatches.push({
            viajeId: viaje.id,
            viaje: {
              id: viaje.id,
              origen: viaje.origen,
              destino: viaje.destino,
              clienteNombre: viaje.clienteNombre || (viaje.cliente ? `${viaje.cliente.nombre} ${viaje.cliente.apellido}` : 'Cliente'),
              clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
              fecha: viaje.fecha,
              precio: Number(viaje.precio),
              tiempoEsperaMinutos: minutosEspera,
              preferenciaSexoChofer: viaje.preferenciaSexoChofer || 'INDISTINTO',
              conMascota: Boolean(viaje.conMascota),
              conSillaRuedas: Boolean(viaje.conSillaRuedas)
            },
            choferId: chofer.id,
            chofer: {
              id: chofer.id,
              nombre: chofer.nombre,
              apellido: chofer.apellido,
              telefono: chofer.telefono,
              sexo: chofer.sexo || 'MASCULINO',
              aceptaMascotas: Boolean(chofer.aceptaMascotas),
              aceptaSillaRuedas: chofer.aceptaSillaRuedas !== false,
              numeroChofer: chofer.numeroChofer
            },
            vehiculoId: chofer.vehiculo?.id || chofer.vehiculoId || null,
            vehiculo: chofer.vehiculo
              ? {
                  id: chofer.vehiculo.id,
                  patente: chofer.vehiculo.patente,
                  marca: chofer.vehiculo.marca,
                  modelo: chofer.vehiculo.modelo
                }
              : null,
            distanciaKm: encDistMatrix[i][j],
            etaMinutos: etaMin
          });
        }
      }

      return {
        success: true,
        totalViajesPendientes: viajesPendientes.length,
        totalChoferesDisponibles: 0,
        matches: encMatches,
        tiempoTotalOptimoMinutos: totalEtaEnc,
        tiempoTotalGreedyMinutos: totalEtaEnc,
        ahorroTotalMinutos: 0,
        porcentajeMejora: 0,
        mensaje:
          encMatches.length > 0
            ? `Despacho encadenado calculado: ${encMatches.length} viaje(s) en cola para choferes próximos a finalizar.`
            : 'No hay choferes disponibles ni próximos a finalizar cerca de los pedidos'
      };
    }

    // 3.1 Métricas basadas en la CONEXIÓN / TURNO ACTIVO del Chofer (Criterios A y B)
    // Buscamos el turno abierto de cada chofer disponible
    const turnosActivos = await prisma.turnoChofer.findMany({
      where: {
        choferId: { in: choferesDisponibles.map((c) => c.id) },
        activo: true
      },
      orderBy: { fechaInicio: 'desc' }
    });

    const mapaTurnos = new Map<string, { fechaInicio: Date; id: string }>();
    for (const t of turnosActivos) {
      if (!mapaTurnos.has(t.choferId)) {
        mapaTurnos.set(t.choferId, { fechaInicio: t.fechaInicio, id: t.id });
      }
    }

    const minFechaInicio = turnosActivos.length > 0
      ? new Date(Math.min(...turnosActivos.map((t) => t.fechaInicio.getTime())))
      : new Date(ahora.getTime() - 24 * 60 * 60 * 1000);

    // Obtener viajes completados desde que se inició el turno más antiguo conectado
    const viajesTurnoChoferes = await prisma.viaje.findMany({
      where: {
        remiseriaId,
        estado: 'COMPLETADO',
        fecha: { gte: minFechaInicio },
        choferId: { in: choferesDisponibles.map((c) => c.id) }
      },
      select: {
        choferId: true,
        precio: true,
        fecha: true,
        updatedAt: true
      },
      orderBy: {
        updatedAt: 'desc'
      }
    });

    const statsChoferTurno = new Map<
      string,
      { recaudadoTurno: number; viajesTurno: number; ultimoViajeFin: Date | null; minutosConectado: number }
    >();

    for (const c of choferesDisponibles) {
      const infoTurno = mapaTurnos.get(c.id);
      const fechaInicio = infoTurno ? infoTurno.fechaInicio : new Date(ahora.getTime() - 60 * 60 * 1000);
      const minutosConectado = Math.max(1, Math.floor((ahora.getTime() - fechaInicio.getTime()) / (1000 * 60)));

      statsChoferTurno.set(c.id, {
        recaudadoTurno: 0,
        viajesTurno: 0,
        ultimoViajeFin: null,
        minutosConectado
      });
    }

    for (const v of viajesTurnoChoferes) {
      if (!v.choferId) continue;
      const infoTurno = mapaTurnos.get(v.choferId);
      const fechaInicioTurno = infoTurno ? infoTurno.fechaInicio : null;

      // Solo contar si el viaje fue completado dentro del turno activo actual del chofer
      if (fechaInicioTurno && v.fecha >= fechaInicioTurno) {
        const stat = statsChoferTurno.get(v.choferId);
        if (stat) {
          stat.recaudadoTurno += Number(v.precio) || 0;
          stat.viajesTurno += 1;
          if (!stat.ultimoViajeFin) {
            stat.ultimoViajeFin = v.updatedAt;
          }
        }
      }
    }

    let maxRecaudacionTurno = 0;
    for (const s of statsChoferTurno.values()) {
      if (s.recaudadoTurno > maxRecaudacionTurno) {
        maxRecaudacionTurno = s.recaudadoTurno;
      }
    }

    // Coordenadas de referencia por defecto (Remisería Chivilcoy centro)
    const fallbackLat = -34.8957;
    const fallbackLng = -60.0189;

    // 4. Construir la Matriz de Costos (ETA en minutos con factor de tráfico y equidad de espera por turno)
    const numChoferes = choferesDisponibles.length;
    const numViajes = viajesPendientes.length;

    // costMatrix[i][j]: costo de asignar Chofer i a Viaje j
    const costMatrix: number[][] = [];
    const etaMatrix: number[][] = [];
    const distanceMatrix: number[][] = [];

    for (let i = 0; i < numChoferes; i++) {
      costMatrix[i] = [];
      etaMatrix[i] = [];
      distanceMatrix[i] = [];
      const chofer = choferesDisponibles[i];

      const choferLat = chofer.vehiculo?.latitud || fallbackLat;
      const choferLng = chofer.vehiculo?.longitud || fallbackLng;

      const statChofer = statsChoferTurno.get(chofer.id) || {
        recaudadoTurno: 0,
        viajesTurno: 0,
        ultimoViajeFin: null,
        minutosConectado: 30
      };

      // Criterio A: Tiempo en turno esperando viaje
      // Si ya completó un viaje en este turno: minutos desde que terminó el último viaje.
      // Si todavía NO completó ningún viaje en este turno: minutos que lleva conectado esperando su primer viaje.
      const minutosEsperandoTurno = statChofer.ultimoViajeFin
        ? Math.max(0, Math.floor((ahora.getTime() - new Date(statChofer.ultimoViajeFin).getTime()) / (1000 * 60)))
        : statChofer.minutosConectado;

      // Bonus por tiempo en espera de turno (hasta 1.5 min de descuento en el costo)
      const bonusEsperaTurno = Math.min(1.5, (minutosEsperandoTurno / 45) * 1.5);

      // Criterio B: Equidad de recaudación de este turno (prioriza a quien recaudó menos en esta conexión)
      const ratioRecaudacion =
        maxRecaudacionTurno > 0 ? (maxRecaudacionTurno - statChofer.recaudadoTurno) / maxRecaudacionTurno : 0.5;
      const bonusEquidadRecaudacion = ratioRecaudacion * 1.5;

      // Criterio C: Turnero / Parada Virtual de Base (prioridad FIFO a choferes en cola de base)
      let bonusParadaVirtual = 0;
      if (chofer.enParadaVirtual && chofer.paradaVirtualIngreso) {
        const minutosEnParada = Math.max(1, Math.floor((ahora.getTime() - new Date(chofer.paradaVirtualIngreso).getTime()) / (1000 * 60)));
        bonusParadaVirtual = 4.0 + Math.min(8.0, minutosEnParada * 0.2);
      }

      // Bonus combinado de desempate por conexión (máximo ~3.0 minutos + base)
      const bonusDesempateChofer = bonusEsperaTurno + bonusEquidadRecaudacion + bonusParadaVirtual;

      for (let j = 0; j < numViajes; j++) {
        const viaje = viajesPendientes[j];
        const viajeCoords = parsearCoordenadas(viaje.origenDetallado) || {
          lat: fallbackLat,
          lng: fallbackLng
        };

        // Distancia en km
        let distanciaKm = calcularDistanciaHaversine(
          choferLat,
          choferLng,
          viajeCoords.lat,
          viajeCoords.lng
        );

        if (distanciaKm < 0.2) distanciaKm = 0.5; // Mínimo urbano

        // Estimación ETA en minutos (velocidad promedio 28 km/h en ciudad + factor desvíos 1.3)
        const etaMinutos = Math.max(2, Math.round(((distanciaKm * 1.3) / 28) * 60));

        // Factor de equidad del cliente: tiempo que lleva esperando el viaje
        const minutosEsperandoCliente = Math.max(
          0,
          Math.floor((ahora.getTime() - new Date(viaje.createdAt).getTime()) / (1000 * 60))
        );

        // Respetar estrictamente la preferencia de sexo del chofer, mascota y silla de ruedas
        const prefSexo = (viaje.preferenciaSexoChofer || 'INDISTINTO').toUpperCase();
        const sexoChofer = (chofer.sexo || 'MASCULINO').toUpperCase();
        const cumplePreferenciaSexo =
          prefSexo === 'INDISTINTO' || prefSexo === sexoChofer;
        const cumpleMascota = !viaje.conMascota || Boolean(chofer.aceptaMascotas);
        const cumpleSillaRuedas = !viaje.conSillaRuedas || Boolean(chofer.aceptaSillaRuedas);
        const parBloqueado = esParBloqueado(
          bloqueosActivos,
          chofer.id,
          viaje.clienteId,
          viaje.clienteTelefono || viaje.cliente?.telefono
        );
        const cumpleRequisitos = !parBloqueado && cumplePreferenciaSexo && cumpleMascota && cumpleSillaRuedas;

        // Costo = ETA - (bonus espera pasajero) - (bonus desempate chofer: Criterio A fila + Criterio B recaudación + Criterio C parada)
        // Si no cumple algún requisito, asignar costo prohibitivo (1e9) para que el algoritmo Húngaro nunca lo empareje.
        // Se suma una base fija (en vez de recortar en 0,01) para que los bonus no "aplanen" el costo:
        // con el recorte, choferes en parada (bonus hasta 12 min) quedaban todos empatados en 0,01 y se
        // elegía al primero de la lista aunque estuviera a 3 km y otro a 60 m.
        const COSTO_BASE = 100;
        const costo = cumpleRequisitos
          ? COSTO_BASE + etaMinutos - minutosEsperandoCliente * 0.4 - bonusDesempateChofer
          : 1e9;

        costMatrix[i][j] = costo;
        etaMatrix[i][j] = etaMinutos;
        distanceMatrix[i][j] = distanciaKm;
      }
    }

    // 5. Ejecutar Algoritmo Húngaro (Kuhn-Munkres)
    const asignacionOptima = algoritmoHungaro(costMatrix);

    // 6. Simular asignación "Greedy" (primero que llegó, asigna al auto más cercano disponible)
    const choferesUsadosGreedy = new Set<number>();
    let tiempoTotalGreedy = 0;

    for (let j = 0; j < numViajes; j++) {
      let mejorChoferIdx = -1;
      let menorEta = Infinity;

      for (let i = 0; i < numChoferes; i++) {
        if (!choferesUsadosGreedy.has(i) && costMatrix[i][j] < 1e8 && etaMatrix[i][j] < menorEta) {
          menorEta = etaMatrix[i][j];
          mejorChoferIdx = i;
        }
      }

      if (mejorChoferIdx !== -1) {
        choferesUsadosGreedy.add(mejorChoferIdx);
        tiempoTotalGreedy += menorEta;
      }
    }

    // 7. Armar la lista de Matches óptimos
    const matches: BatchMatch[] = [];
    let tiempoTotalOptimo = 0;

    for (let i = 0; i < numChoferes; i++) {
      const j = asignacionOptima[i];
      if (j !== undefined && j >= 0 && j < numViajes) {
        const viaje = viajesPendientes[j];
        const chofer = choferesDisponibles[i];
        const distKm = distanceMatrix[i][j];
        const etaMin = etaMatrix[i][j];

        tiempoTotalOptimo += etaMin;

        const minutosEspera = Math.max(
          0,
          Math.floor((ahora.getTime() - new Date(viaje.createdAt).getTime()) / (1000 * 60))
        );

        const statChofer = statsChoferTurno.get(chofer.id) || {
          recaudadoTurno: 0,
          viajesTurno: 0,
          ultimoViajeFin: null,
          minutosConectado: 30
        };

        const minutosEsperandoTurno = statChofer.ultimoViajeFin
          ? Math.max(0, Math.floor((ahora.getTime() - new Date(statChofer.ultimoViajeFin).getTime()) / (1000 * 60)))
          : statChofer.minutosConectado;

        matches.push({
          viajeId: viaje.id,
          viaje: {
            id: viaje.id,
            origen: viaje.origen,
            destino: viaje.destino,
            clienteNombre: viaje.clienteNombre || (viaje.cliente ? `${viaje.cliente.nombre} ${viaje.cliente.apellido}` : 'Cliente'),
            clienteTelefono: viaje.clienteTelefono || viaje.cliente?.telefono || null,
            fecha: viaje.fecha,
            precio: Number(viaje.precio),
            tiempoEsperaMinutos: minutosEspera,
            preferenciaSexoChofer: viaje.preferenciaSexoChofer || 'INDISTINTO',
            conMascota: Boolean(viaje.conMascota),
            conSillaRuedas: Boolean(viaje.conSillaRuedas)
          },
          choferId: chofer.id,
          chofer: {
            id: chofer.id,
            nombre: chofer.nombre,
            apellido: chofer.apellido,
            telefono: chofer.telefono,
            sexo: chofer.sexo || 'MASCULINO',
            aceptaMascotas: Boolean(chofer.aceptaMascotas),
            aceptaSillaRuedas: chofer.aceptaSillaRuedas !== false,
            numeroChofer: chofer.numeroChofer,
            recaudadoHoy: statChofer.recaudadoTurno,
            viajesHoy: statChofer.viajesTurno,
            minutosEsperandoTurno
          },
          vehiculoId: chofer.vehiculo?.id || chofer.vehiculoId || null,
          vehiculo: chofer.vehiculo
            ? {
                id: chofer.vehiculo.id,
                patente: chofer.vehiculo.patente,
                marca: chofer.vehiculo.marca,
                modelo: chofer.vehiculo.modelo
              }
            : null,
          distanciaKm: distKm,
          etaMinutos: etaMin
        });
      }
    }

    // 8. Calcular ahorro y métricas de mejora
    const ahorroTotal = Math.max(0, tiempoTotalGreedy - tiempoTotalOptimo);
    const porcentajeMejora =
      tiempoTotalGreedy > 0 ? Math.round((ahorroTotal / tiempoTotalGreedy) * 100) : 0;

    return {
      success: true,
      totalViajesPendientes: numViajes,
      totalChoferesDisponibles: numChoferes,
      matches,
      tiempoTotalOptimoMinutos: tiempoTotalOptimo,
      tiempoTotalGreedyMinutos: tiempoTotalGreedy,
      ahorroTotalMinutos: ahorroTotal,
      porcentajeMejora,
      mensaje:
        matches.length > 0
          ? `Lote óptimo calculado: ${matches.length} asignaciones listas.${
              ahorroTotal > 0
                ? ` Ahorro estimado de espera global: ${ahorroTotal} min (${porcentajeMejora}% más rápido).`
                : ''
            }`
          : 'No se encontraron combinaciones viables en este momento'
    };
  },

  /**
   * Aplica en firme las asignaciones de un lote en la Base de Datos
   */
  async aplicarLote(
    remiseriaId: string,
    matches: Array<{ viajeId: string; choferId: string; vehiculoId?: string | null }>,
    coordinadorUserId?: string
  ) {
    if (!matches || matches.length === 0) {
      throw new Error('No se enviaron asignaciones para aplicar');
    }

    const io = getIO();
    const resultados = [];

    // Ejecutar transacciones por cada viaje
    for (const match of matches) {
      const { viajeId, choferId, vehiculoId } = match;

      // Obtener chofer para resolver vehículo si no fue enviado
      const chofer = await prisma.chofer.findUnique({
        where: { id: choferId },
        include: { vehiculo: true }
      });

      if (!chofer) continue;

      const finalVehiculoId = vehiculoId || chofer.vehiculoId || null;

      // Solo se ofrece si el viaje sigue pendiente y sin chofer. Entre el cálculo del lote y este
      // punto el cliente puede haberlo cancelado (o otro chofer tomado): escribir sin esa condición
      // revivía el viaje cancelado y se lo seguía ofreciendo a los choferes cada pocos segundos.
      const ofertado = await prisma.viaje.updateMany({
        where: { id: viajeId, estado: 'PENDIENTE', choferId: null },
        data: {
          choferId: chofer.id,
          vehiculoId: finalVehiculoId,
          asignadoPorRol: coordinadorUserId ? 'COORDINADOR' : 'SISTEMA'
        }
      });
      if (ofertado.count === 0) continue;

      const viajeActualizado = await prisma.viaje.findUnique({
        where: { id: viajeId },
        include: {
          cliente: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              email: true
            }
          },
          chofer: {
            select: {
              id: true,
              nombre: true,
              apellido: true,
              telefono: true,
              numeroChofer: true,
              vehiculo: {
                select: {
                  id: true,
                  patente: true,
                  marca: true,
                  modelo: true,
                  color: true
                }
              }
            }
          },
          vehiculo: {
            select: {
              id: true,
              patente: true,
              marca: true,
              modelo: true,
              color: true
            }
          }
        }
      });
      if (!viajeActualizado) continue;

      // Nota: no sacamos al chofer de la parada virtual todavía; se libera cuando acepte el viaje en su app.

      // Registrar auditoría de uso si fue hecho por un coordinador
      if (coordinadorUserId) {
        try {
          await prisma.appUsage.create({
            data: {
              userId: coordinadorUserId,
              userEmail: 'coordinador@remisesbruno.com',
              action: 'BATCH_DISPATCH_ASSIGN',
              details: JSON.stringify({
                viajeId,
                choferId,
                vehiculoId: finalVehiculoId,
                metodo: 'HUNGARIAN_OPTIMAL',
                requiereAceptacion: true
              })
            }
          });
        } catch (e) {
          // No detener si falla el log
        }
      }

      // Notificar al Chofer y a la Central en tiempo real vía WebSockets
      if (io) {
        // Sala de la remisería (central, mapa y app del chofer para mostrar la oferta)
        io.to(remiseriaId).emit('viaje_estado_actualizado', {
          viajeId,
          estado: 'PENDIENTE',
          choferId: chofer.id,
          mensaje: `Viaje ofertado óptimamente a ${chofer.nombre} ${chofer.apellido} (esperando aceptación)`
        });
      }

      resultados.push(viajeActualizado);
    }

    // Notificación especial de lote enviado a toda la central
    if (io && resultados.length > 0) {
      io.to(remiseriaId).emit('lote_asignado_completado', {
        totalAsignados: resultados.length,
        viajes: resultados.map((v) => ({ id: v.id, chofer: `${v.chofer?.nombre} ${v.chofer?.apellido}` }))
      });
    }

    return {
      success: true,
      totalAsignados: resultados.length,
      data: resultados,
      message: `¡Lote enviado! Se ofertaron ${resultados.length} viaje(s) a los choferes (esperando aceptación).`
    };
  }
};

// ============================================================================
// DESPACHO INTELIGENTE AUTOMÁTICO POR LOTES
// Solo se ejecuta cuando hay viajes pendientes sin asignar; si un chofer no
// acepta en 25s, libera la oferta para reasignar al siguiente móvil óptimo.
// ============================================================================
const LOTE_OFERTA_TTL_MS = 25000;
const loteOfertasActivas = new Map<string, { choferId: string; expiraEn: number }>();
let batchAutoRunning = false;

export async function ejecutarCicloDespachoInteligente() {
  if (batchAutoRunning) return;
  batchAutoRunning = true;
  try {
    const ahoraMs = Date.now();

    // 1. Liberar ofertas de lote vencidas que el chofer no aceptó en 25s
    for (const [viajeId, info] of loteOfertasActivas.entries()) {
      if (ahoraMs >= info.expiraEn) {
        loteOfertasActivas.delete(viajeId);
        try {
          const v = await prisma.viaje.findUnique({
            where: { id: viajeId },
            select: { id: true, estado: true, choferId: true, remiseriaId: true }
          });
          if (v && v.estado === 'PENDIENTE' && v.choferId === info.choferId) {
            await prisma.viaje.update({
              where: { id: viajeId },
              data: { choferId: null, vehiculoId: null }
            });
          }
        } catch {}
      }
    }

    // 2. Consultar únicamente remiserías que tengan viajes normales PENDIENTES sin chofer (excluyendo mandados manuales)
    const viajesPendientes = await prisma.viaje.findMany({
      where: {
        estado: 'PENDIENTE',
        choferId: null,
        artEmpresaId: null,
        tipoServicio: { not: 'MANDADO' },
        fecha: { lte: limiteViajeVigente() }
      },
      select: { remiseriaId: true },
      distinct: ['remiseriaId']
    });

    if (!viajesPendientes || viajesPendientes.length === 0) {
      return;
    }

    // 3. Ejecutar algoritmo óptimo por lote en cada remisería con pedidos pendientes
    for (const { remiseriaId } of viajesPendientes) {
      if (!remiseriaId) continue;
      const optimizacion = await batchDispatchService.calcularLoteOptimo(remiseriaId);
      if (optimizacion.success && optimizacion.matches.length > 0) {
        const matchesPayload = optimizacion.matches.map((m) => ({
          viajeId: m.viajeId,
          choferId: m.choferId,
          vehiculoId: m.vehiculoId
        }));
        const res = await batchDispatchService.aplicarLote(remiseriaId, matchesPayload);
        if (res.success && res.totalAsignados > 0) {
          for (const m of matchesPayload) {
            loteOfertasActivas.set(m.viajeId, {
              choferId: m.choferId,
              expiraEn: Date.now() + LOTE_OFERTA_TTL_MS
            });
          }
          console.log(
            `⚡ [Despacho Inteligente] Remisería ${remiseriaId}: ${res.totalAsignados} viaje(s) ofertados óptimamente por lote.`
          );
        }
      }
    }
  } catch (err) {
    console.error('Error en ciclo de despacho inteligente por lote:', err);
  } finally {
    batchAutoRunning = false;
  }
}

export function iniciarDespachoOptimoAutomatico() {
  console.log('⚡ Servicio de despacho inteligente automático por lotes iniciado (cada 15s cuando hay pendientes).');
  setInterval(() => {
    ejecutarCicloDespachoInteligente().catch(() => {});
  }, 15000);
}
