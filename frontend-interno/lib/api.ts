import axios from 'axios';
import {
  LoginCredentials,
  RegisterData,
  ApiResponse,
  AuthResponse,
  Remiseria,
  Duenio,
  CreateRemiseriaData,
  UpdateRemiseriaData,
  CreateDuenioData,
  UpdateDuenioData,
  Coordinador,
  CreateCoordinadorData,
  UpdateCoordinadorData,
  Chofer,
  CreateChoferData,
  UpdateChoferData,
  Vehiculo,
  CreateVehiculoData,
  UpdateVehiculoData,
  SolicitudViajeData,
  CalculoPrecioData,
  ReservaClienteData,
  ViajeCliente,
  ReservaCliente,
  Cliente,
  PagoCuentaCorriente,
  Viaje,
  ArtEmpresa,
  ResumenDocumentacion,
  CreateArtEmpresaData,
  UpdateArtEmpresaData,
  FacturacionArtResponse,
  CrearViajeArtData,
  GastoRemiseria,
  CreateGastoRemiseriaData,
  GastosRemiseriaResponse,
  AlertasPendientesDuenioResponse,
  CotizacionLargaDistancia
} from '@/types';

export const getApiBaseUrl = (): string => {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (typeof window !== 'undefined') {
    return `http://${window.location.hostname}:3001/api`;
  }
  return 'http://localhost:3001/api';
};

export const getSocketUrl = (): string => {
  if (process.env.NEXT_PUBLIC_SOCKET_URL) {
    return process.env.NEXT_PUBLIC_SOCKET_URL;
  }
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/?$/, '');
  }
  if (typeof window !== 'undefined') {
    return `http://${window.location.hostname}:3001`;
  }
  return 'http://localhost:3001';
};

const API_BASE_URL = getApiBaseUrl();

// Crear instancia de axios
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000, // 15 segundos de timeout (resiliente en 4G rural/ruta)
});

// Interceptor para agregar token de autorización y auto-detectar host dinámico (PC o Celular en red local)
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined' && !process.env.NEXT_PUBLIC_API_URL) {
    config.baseURL = `http://${window.location.hostname}:3001/api`;
  }
  const token =
    (typeof window !== 'undefined' && sessionStorage.getItem('interno_accessToken')) ||
    localStorage.getItem('interno_accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor para manejar errores de red en GET (1 reintento) y token expirado (401/403)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Reintento automático silencioso (1 vez) solo para GET cuando se corta 4G o da timeout
    const isNetworkOrTimeout = !error.response || error.code === 'ECONNABORTED';
    if (
      isNetworkOrTimeout &&
      originalRequest &&
      String(originalRequest.method || '').toLowerCase() === 'get' &&
      !originalRequest._networkRetry
    ) {
      originalRequest._networkRetry = true;
      await new Promise((r) => setTimeout(r, 800));
      return api(originalRequest);
    }

    const responseMsg = String(error.response?.data?.message || error.response?.data?.error || '').toLowerCase();
    const isAuthTokenError =
      error.response?.status === 401 ||
      (error.response?.status === 403 &&
        (responseMsg.includes('token') ||
          responseMsg.includes('expir') ||
          responseMsg.includes('sesi') ||
          responseMsg.includes('autentic')));

    if (
      isAuthTokenError &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/chofer/login') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      originalRequest._retry = true;

      try {
        const refreshToken =
          (typeof window !== 'undefined' && sessionStorage.getItem('interno_refreshToken')) ||
          localStorage.getItem('interno_refreshToken');
        if (refreshToken) {
          const response = await axios.post(`${getApiBaseUrl()}/auth/refresh`, {
            refreshToken,
          });

          const { accessToken } = response.data.data;
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('interno_accessToken', accessToken);
            const hostname = window.location.hostname.toLowerCase();
            const domainPart = hostname.includes('brunoremises.com.ar') ? '; domain=.brunoremises.com.ar' : '';
            const expires = '; expires=' + new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toUTCString();
            const secure = window.location.protocol === 'https:' ? '; Secure' : '';
            document.cookie = `bruno_interno_access_token=${encodeURIComponent(accessToken)}${expires}${domainPart}; path=/; SameSite=Lax${secure}`;
          }
          localStorage.setItem('interno_accessToken', accessToken);

          originalRequest.headers.Authorization = `Bearer ${accessToken}`;
          return api(originalRequest);
        }
      } catch (refreshError) {
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem('interno_accessToken');
          sessionStorage.removeItem('interno_refreshToken');
          sessionStorage.removeItem('interno_user');
        }
        localStorage.removeItem('interno_accessToken');
        localStorage.removeItem('interno_refreshToken');
        localStorage.removeItem('interno_user');
        window.location.href = '/login';
      }
    }

    const status = error.response?.status;
    const reqUrl = String(originalRequest?.url || '');
    const reqMethod = String(originalRequest?.method || 'get').toLowerCase();
    const isSilentPolling =
      reqMethod === 'get' &&
      (reqUrl.includes('/disponibilidad') ||
        reqUrl.includes('/mi-estado') ||
        reqUrl.includes('/cliente/viajes') ||
        reqUrl.includes('/tracking/'));

    if (
      typeof window !== 'undefined' &&
      !isSilentPolling &&
      (!status || status >= 500 || status === 429)
    ) {
      window.dispatchEvent(
        new CustomEvent('remiseria-system-error', {
          detail: {
            status,
            message: error.response?.data?.message || error.response?.data?.error,
          },
        })
      );
    }

    return Promise.reject(error);
  }
);

// Función helper para manejar respuestas de la API
const handleApiResponse = <T>(response: any): ApiResponse<T> => {
  if (response.data) {
    return response.data;
  }
  return {
    success: false,
    message: 'Tuvimos un inconveniente en el sistema. Comunicate a nuestros teléfonos fijos: 2346-427637 o 2346-433000.',
  };
};

// Formateador amigable de errores (400, 404, 429, 500, red) con derivación a teléfonos fijos
const formatEmergencyError = (error: any, actionLabel?: string, showModal: boolean = false): string => {
  const status = error?.response?.status;
  const backendMsg = error?.response?.data?.message || error?.response?.data?.error || '';
  const telefonosSuffix = 'Por favor comunicate a los teléfonos fijos 2346-427637 o 2346-433000.';

  if (showModal && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('remiseria-system-error', {
        detail: {
          status,
          action: actionLabel,
          message: backendMsg,
        },
      })
    );
  }

  // Si el mensaje del backend ya incluye los teléfonos fijos, devolverlo directo
  if (backendMsg && (backendMsg.includes('2346-427637') || backendMsg.includes('2346-433000'))) {
    return backendMsg;
  }

  // Si es un error 500+, caída de red o error genérico ("Error interno...", "Error 500", etc.)
  if (!status || status >= 500 || status === 404 || status === 429 || /error interno|500|400|network/i.test(backendMsg)) {
    return `Tuvimos un inconveniente momentáneo${actionLabel ? ` al ${actionLabel.toLowerCase()}` : ''}. ${telefonosSuffix}`;
  }

  // Si es un 400 con mensaje específico, lo acompañamos de los teléfonos fijos para que no pierda el viaje
  if (backendMsg) {
    return `${backendMsg}. Si necesitás asistencia inmediata, llamanos al 2346-427637 o 2346-433000.`;
  }

  return `No pudimos completar la solicitud. ${telefonosSuffix}`;
};

// Servicios de autenticación
export const authService = {
  login: async (credentials: LoginCredentials): Promise<ApiResponse<AuthResponse>> => {
    try {
      const response = await api.post('/auth/login', credentials);
      return handleApiResponse<AuthResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al iniciar sesión',
      };
    }
  },

  loginChofer: async (dni: string): Promise<ApiResponse<AuthResponse>> => {
    try {
      const response = await api.post('/auth/chofer/login', { dni });
      return handleApiResponse<AuthResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'DNI no registrado',
      };
    }
  },

  validateToken: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/auth/validate');
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error validando token',
      };
    }
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/auth/change-password', { currentPassword, newPassword });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cambiar la contraseña',
      };
    }
  },

  forgotPassword: async (email: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/auth/forgot-password', { email });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Error al solicitar enlace',
      };
    }
  },

  register: async (data: RegisterData): Promise<ApiResponse<AuthResponse>> => {
    try {
      const response = await api.post('/auth/register', data);
      return handleApiResponse<AuthResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al registrar usuario',
      };
    }
  },

  registerCliente: async (data: any): Promise<ApiResponse<AuthResponse>> => {
    try {
      const response = await api.post('/auth/register-cliente', data);
      return handleApiResponse<AuthResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Error al registrar cliente',
      };
    }
  },

  verificarDni: async (dni: string): Promise<ApiResponse<any>> => {
    try {
      const cleanDni = dni.replace(/\D/g, '');
      const response = await api.get(`/auth/verificar-dni/${cleanDni}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'No se pudo verificar el DNI en ARCA / AFIP',
      };
    }
  },

  refreshToken: async (refreshToken: string): Promise<ApiResponse<{ accessToken: string }>> => {
    try {
      const response = await api.post('/auth/refresh', { refreshToken });
      return handleApiResponse<{ accessToken: string }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al renovar token',
      };
    }
  },
};

// Servicios de remiserías
export const remiseriaService = {
  getActiva: async (): Promise<ApiResponse<Remiseria>> => {
    try {
      const response = await api.get('/remiserias/activa');
      return handleApiResponse<Remiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar remisería activa',
      };
    }
  },
  getAll: async (params?: { lite?: boolean }): Promise<ApiResponse<Remiseria[]>> => {
    try {
      const response = await api.get('/remiserias', {
        params: params?.lite ? { lite: 'true' } : undefined,
      });
      return handleApiResponse<Remiseria[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar remiserías',
      };
    }
  },

  getById: async (id: string): Promise<ApiResponse<Remiseria>> => {
    try {
      const response = await api.get(`/remiserias/${id}`);
      return handleApiResponse<Remiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar remisería',
      };
    }
  },

  create: async (data: CreateRemiseriaData): Promise<ApiResponse<Remiseria>> => {
    try {
      const response = await api.post('/remiserias', data);
      return handleApiResponse<Remiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al crear remisería',
      };
    }
  },

  update: async (id: string, data: UpdateRemiseriaData): Promise<ApiResponse<Remiseria>> => {
    try {
      const response = await api.put(`/remiserias/${id}`, data);
      return handleApiResponse<Remiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar remisería',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/remiserias/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar remisería',
      };
    }
  },
};

// Servicios de dueños
export const duenioService = {
  getAll: async (): Promise<ApiResponse<Duenio[]>> => {
    try {
      const response = await api.get('/duenios');
      return handleApiResponse<Duenio[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar dueños',
      };
    }
  },

  getById: async (id: string): Promise<ApiResponse<Duenio>> => {
    try {
      const response = await api.get(`/duenios/${id}`);
      return handleApiResponse<Duenio>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar dueño',
      };
    }
  },

  create: async (data: CreateDuenioData): Promise<ApiResponse<Duenio>> => {
    try {
      const response = await api.post('/duenios', data);
      return handleApiResponse<Duenio>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al crear dueño',
      };
    }
  },

  update: async (id: string, data: UpdateDuenioData): Promise<ApiResponse<Duenio>> => {
    try {
      const response = await api.put(`/duenios/${id}`, data);
      return handleApiResponse<Duenio>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar dueño',
      };
    }
  },

  toggleStatus: async (id: string): Promise<ApiResponse<Duenio>> => {
    try {
      const response = await api.patch(`/duenios/${id}/toggle-status`);
      return handleApiResponse<Duenio>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cambiar estado del dueño',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/duenios/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar dueño',
      };
    }
  },
};

// Servicios de coordinadores
export const coordinadorService = {
  getAll: async (): Promise<ApiResponse<Coordinador[]>> => {
    try {
      const response = await api.get('/coordinadores');
      return handleApiResponse<Coordinador[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar coordinadores',
      };
    }
  },

  getByRemiseria: async (remiseriaId: string): Promise<ApiResponse<Coordinador[]>> => {
    try {
      const response = await api.get(`/coordinadores/remiseria/${remiseriaId}`);
      return handleApiResponse<Coordinador[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar coordinadores',
      };
    }
  },

  getById: async (id: string): Promise<ApiResponse<Coordinador>> => {
    try {
      const response = await api.get(`/coordinadores/${id}`);
      return handleApiResponse<Coordinador>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar coordinador',
      };
    }
  },

  create: async (data: CreateCoordinadorData): Promise<ApiResponse<Coordinador>> => {
    try {
      const response = await api.post('/coordinadores', data);
      return handleApiResponse<Coordinador>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al crear coordinador',
      };
    }
  },

  update: async (id: string, data: UpdateCoordinadorData): Promise<ApiResponse<Coordinador>> => {
    try {
      const response = await api.put(`/coordinadores/${id}`, data);
      return handleApiResponse<Coordinador>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar coordinador',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/coordinadores/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar coordinador',
      };
    }
  },

  toggleStatus: async (id: string): Promise<ApiResponse<Coordinador>> => {
    try {
      const response = await api.patch(`/coordinadores/${id}/toggle-status`);
      return handleApiResponse<Coordinador>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cambiar estado del coordinador',
      };
    }
  },
};

// Servicios de choferes
export const choferService = {
  responderMensajeCentral: async (data: {
    mensajeId?: string;
    respuesta: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/mensaje-central/responder', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al responder a la central',
      };
    }
  },

  getAll: async (): Promise<ApiResponse<Chofer[]>> => {
    try {
      const response = await api.get('/choferes');
      return handleApiResponse<Chofer[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar choferes',
      };
    }
  },

  getByRemiseria: async (remiseriaId: string): Promise<ApiResponse<Chofer[]>> => {
    try {
      const response = await api.get(`/choferes/remiseria/${remiseriaId}`);
      return handleApiResponse<Chofer[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar choferes',
      };
    }
  },

  getById: async (id: string): Promise<ApiResponse<Chofer>> => {
    try {
      const response = await api.get(`/choferes/${id}`);
      return handleApiResponse<Chofer>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar chofer',
      };
    }
  },

  create: async (data: CreateChoferData): Promise<ApiResponse<Chofer>> => {
    try {
      const response = await api.post('/choferes', data);
      return handleApiResponse<Chofer>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al crear chofer',
      };
    }
  },

  update: async (id: string, data: UpdateChoferData): Promise<ApiResponse<Chofer>> => {
    try {
      const response = await api.put(`/choferes/${id}`, data);
      return handleApiResponse<Chofer>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar chofer',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/choferes/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar chofer',
      };
    }
  },

  toggleStatus: async (id: string): Promise<ApiResponse<Chofer>> => {
    try {
      const response = await api.patch(`/choferes/${id}/toggle-status`);
      return handleApiResponse<Chofer>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cambiar estado del chofer',
      };
    }
  },

  updateOnlineStatus: async (
    isOnline: boolean,
    choferId?: string,
    odometros?: { odometroInicio?: number; odometroFin?: number }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch('/choferes/online-status', {
        isOnline,
        choferId,
        ...(odometros || {}),
      });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar estado online',
      };
    }
  },

  getMiEstado: async (choferId?: string): Promise<ApiResponse<{ chofer: any; viajeActual: any; viajeEnColaEncadenado?: any; viajesDisponibles: any[]; viajesProgramados?: any[]; viajeEnColaTabla?: any; turnoActivo?: any; enPausa?: boolean; motivoPausa?: string | null; pausaInicio?: string | null; puestoEnTabla?: number | null; totalEnTabla?: number; documentacion?: ResumenDocumentacion }>> => {
    try {
      const response = await api.get('/choferes/mi-estado', { params: choferId ? { choferId } : undefined });
      return handleApiResponse<{ chofer: any; viajeActual: any; viajeEnColaEncadenado?: any; viajesDisponibles: any[]; viajesProgramados?: any[]; viajeEnColaTabla?: any; turnoActivo?: any; enPausa?: boolean; motivoPausa?: string | null; pausaInicio?: string | null; puestoEnTabla?: number | null; totalEnTabla?: number; documentacion?: ResumenDocumentacion }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener estado del chofer',
      };
    }
  },

  togglePausa: async (enPausa: boolean, motivo?: string, choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/turno/pausa', { enPausa, motivo, choferId });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cambiar pausa de turno',
      };
    }
  },

  aceptarViaje: async (viajeId: string, choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/aceptar`, { choferId });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al aceptar viaje',
      };
    }
  },

  rechazarViaje: async (viajeId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/rechazar`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al rechazar viaje',
      };
    }
  },

  actualizarEstadoViaje: async (
    viajeId: string,
    estado: 'ACEPTADO' | 'EN_CAMINO' | 'EN_CURSO' | 'COMPLETADO' | 'CANCELADO',
    distancias?: {
      distanciaKmConPasajero?: number;
      distanciaKmSinPasajero?: number;
      metodoPago?: 'EFECTIVO' | 'TRANSFERENCIA' | 'CUENTA_CORRIENTE';
      destinoTransferencia?: 'CUENTA_PROPIA' | 'CUENTA_AGENCIA';
      precioFinal?: number;
      pin?: string;
      montoPeajes?: number;
      observacionesPeaje?: string;
    }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/choferes/viajes/${viajeId}/estado`, {
        estado,
        ...(distancias || {}),
      });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar estado del viaje',
      };
    }
  },

  agregarParada: async (
    viajeId: string,
    parada: { direccion: string; lat?: number; lon?: number }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/paradas`, parada);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al agregar parada',
      };
    }
  },

  avisarLlegando: async (viajeId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/avisar-llegando`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al avisar llegada',
      };
    }
  },

  reportarViajeImpago: async (
    viajeId: string,
    datos: {
      motivo: 'SE_ESCAPO' | 'NO_VOLVIO' | 'OTRO';
      observaciones?: string;
      distanciaKmConPasajero?: number;
      distanciaKmSinPasajero?: number;
      precioFinal?: number;
    }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/impago`, datos);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al registrar el viaje impago',
      };
    }
  },

  reportarPasajeroAusente: async (viajeId: string, observaciones?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/pasajero-ausente`, { observaciones });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al reportar pasajero ausente',
      };
    }
  },

  // Cobros de cancelaciones entre choferes que falta confirmar como entregados
  getEntregasDeudas: async (): Promise<ApiResponse<{ aRecibir: any[]; aEntregar: any[] }>> => {
    try {
      const response = await api.get('/choferes/deudas-cancelacion/entregas');
      return handleApiResponse<{ aRecibir: any[]; aEntregar: any[] }>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al cargar los cobros' };
    }
  },

  // El chofer dueño de la plata confirma que el otro chofer se la entregó
  confirmarEntregaDeuda: async (deudaId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/deudas-cancelacion/${deudaId}/entregada`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al confirmar la entrega' };
    }
  },

  cobrarDeudaCancelacion: async (
    deudaId: string,
    viajeCobroId?: string
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/deudas-cancelacion/${deudaId}/cobrar`, { viajeCobroId });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al marcar deuda cobrada',
      };
    }
  },

  controlarEspera: async (viajeId: string, accion: 'INICIAR' | 'PAUSAR'): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/espera`, { accion });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al controlar espera',
      };
    }
  },

  getVehiculosDisponibles: async (): Promise<ApiResponse<Vehiculo[]>> => {
    try {
      const response = await api.get('/choferes/vehiculos-disponibles');
      return handleApiResponse<Vehiculo[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar vehículos disponibles',
      };
    }
  },

  updateMiPerfil: async (data: {
    vehiculoId?: string | null;
    fotoUrl?: string | null;
    vtoLicencia?: string | null;
    vtoSeguro?: string | null;
    vtoVtv?: string | null;
    vtoMatafuego?: string | null;
    aceptaMascotas?: boolean;
    aceptaSillaRuedas?: boolean;
    aceptaBaul?: boolean;
    transferenciaAlias?: string | null;
    transferenciaCbu?: string | null;
    transferenciaTitular?: string | null;
    transferenciaBanco?: string | null;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch('/choferes/mi-perfil', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar perfil',
      };
    }
  },

  // Con `limit` el backend pagina (cursor = id del último viaje recibido) y, en la primera página,
  // devuelve los totales del período en `resumen`. `desde`/`hasta` aceptan YYYY-MM-DD o ISO con hora.
  getMisViajes: async (
    choferId?: string,
    filters?: { fecha?: string; desde?: string; hasta?: string; limit?: number; cursor?: string }
  ): Promise<
    ApiResponse<any[]> & {
      paginacion?: { hayMas: boolean; siguienteCursor: string | null };
      resumen?: { totalViajes: number; totalRecaudado: number; totalKmConPas: number };
    }
  > => {
    try {
      const params: any = {};
      if (choferId) params.choferId = choferId;
      if (filters?.fecha) params.fecha = filters.fecha;
      if (filters?.desde) params.desde = filters.desde;
      if (filters?.hasta) params.hasta = filters.hasta;
      if (filters?.limit) params.limit = filters.limit;
      if (filters?.cursor) params.cursor = filters.cursor;

      const response = await api.get('/choferes/mis-viajes', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cargar viajes del chofer',
      };
    }
  },

  getMisTurnos: async (
    choferId?: string,
    filters?: { fecha?: string; desde?: string; hasta?: string }
  ): Promise<ApiResponse<any[]>> => {
    try {
      const params: any = {};
      if (choferId) params.choferId = choferId;
      if (filters?.fecha) params.fecha = filters.fecha;
      if (filters?.desde) params.desde = filters.desde;
      if (filters?.hasta) params.hasta = filters.hasta;

      const response = await api.get('/choferes/turnos', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cargar turnos del chofer',
      };
    }
  },

  // Turnos y Tracking de Kilometraje
  getTurnoActivo: async (choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/choferes/turno/activo', { params: choferId ? { choferId } : undefined });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener turno activo',
      };
    }
  },

  iniciarTurno: async (data: { odometroInicio?: number; observaciones?: string; choferId?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/turno/iniciar', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al iniciar turno',
      };
    }
  },

  asignarVehiculo: async (
    choferId: string,
    vehiculoId: string | null
  ): Promise<ApiResponse<Chofer>> => {
    try {
      const response = await api.patch(`/choferes/${choferId}/asignar-vehiculo`, {
        vehiculoId: vehiculoId || null,
      });
      return handleApiResponse<Chofer>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al asignar vehículo al chofer',
      };
    }
  },

  desconectarChofer: async (
    choferId: string,
    motivo?: string
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/choferes/${choferId}/desconectar`, {
        motivo: motivo?.trim() || undefined,
      });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al desconectar al chofer',
      };
    }
  },

  finalizarTurno: async (data: {
    odometroFin?: number;
    observaciones?: string;
    choferId?: string;
    gastoCombustible?: { monto: number; subtipoCombustible?: 'NAFTA_GASOIL' | 'GNC'; descripcion?: string };
    otroGasto?: { monto: number; tipo?: string; descripcion?: string };
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/turno/finalizar', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al finalizar turno',
      };
    }
  },

  getResumenCierreTurno: async (params?: { choferId?: string; turnoId?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/choferes/turno/resumen-cierre', { params });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener resumen de arqueo de turno',
      };
    }
  },

  calificarPasajero: async (
    viajeId: string,
    data: { estrellas: number; tags?: string[]; comentario?: string; pasajeroConflictivo?: boolean }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/viajes/${viajeId}/calificar-pasajero`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al calificar pasajero',
      };
    }
  },

  anotarseParadaVirtual: async (choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/parada-virtual/anotarse', { choferId });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al anotarse en la parada virtual',
      };
    }
  },

  salirParadaVirtual: async (choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/parada-virtual/salir', { choferId });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al salir de la parada virtual',
      };
    }
  },

  getEstadoParadaVirtual: async (choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/choferes/parada-virtual/estado', { params: choferId ? { choferId } : undefined });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener estado de parada virtual',
      };
    }
  },

  crearViajeCalle: async (data: {
    origen?: string;
    destino?: string;
    origenDetallado?: string;
    destinoDetallado?: string;
    clienteNombre?: string;
    clienteTelefono?: string;
    pinPasajero?: string;
    precioInicial?: number;
    conRetorno?: boolean;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/viaje-calle', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al iniciar viaje de calle',
      };
    }
  },

  actualizarKmTurno: async (data: { kmConPasajeroDelta?: number; kmSinPasajeroDelta?: number; choferId?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch('/choferes/turno/actualizar-km', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar km del turno',
      };
    }
  },

  // Gastos del Chofer
  getMisGastos: async (params?: { tipo?: string; fechaDesde?: string; fechaHasta?: string; choferId?: string }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/choferes/gastos', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener gastos',
      };
    }
  },

  crearGasto: async (data: {
    tipo: 'COMBUSTIBLE' | 'REPARACION' | 'MANTENIMIENTO' | 'PEAJE' | 'LAVADO' | 'OTRO';
    subtipoCombustible?: 'NAFTA_GASOIL' | 'GNC';
    monto: number;
    kilometraje?: number;
    litros?: number;
    descripcion?: string;
    comprobanteUrl?: string;
    fecha?: string;
    choferId?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/gastos', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al registrar gasto',
      };
    }
  },

  eliminarGasto: async (gastoId: string, choferId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.delete(`/choferes/gastos/${gastoId}`, { params: choferId ? { choferId } : undefined });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar gasto',
      };
    }
  },

  getResumenFinanciero: async (params?: { fechaDesde?: string; fechaHasta?: string; choferId?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/choferes/resumen-financiero', { params });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener resumen financiero',
      };
    }
  },

  // Auto-registro y Aprobación
  verificarDni: async (dni: string): Promise<ApiResponse<any>> => {
    try {
      const cleanDni = dni.replace(/\D/g, '');
      const response = await api.get(`/auth/verificar-dni/${cleanDni}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'No se pudo verificar el DNI en ARCA / AFIP',
      };
    }
  },

  registroPublico: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/registro', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al enviar registro de chofer',
      };
    }
  },

  getRemiseriasDisponibles: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/choferes/remiserias-disponibles');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener remiserías',
      };
    }
  },

  aprobar: async (
    id: string,
    data?: { comisionPorcentaje?: number; vehiculoId?: string; numeroChofer?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/choferes/${id}/aprobar`, data || {});
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al aprobar chofer',
      };
    }
  },

  rechazar: async (id: string, motivoRechazo?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/choferes/${id}/rechazar`, { motivoRechazo });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al rechazar solicitud',
      };
    }
  },

  enviarAlertaSos: async (data: {
    viajeId?: string;
    lat?: number;
    lon?: number;
    mensaje?: string;
    silenciosa?: boolean;
    tipoAlerta?: 'SOS' | 'AVERIA';
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/sos', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al enviar alerta a la central',
      };
    }
  },
};

// Servicios de vehículos
export const vehiculoService = {
  getPropietarios: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/vehiculos/propietarios');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar propietarios',
      };
    }
  },

  upsertPropietario: async (data: {
    id?: string;
    nombreActual?: string;
    nombre: string;
    whatsapp?: string;
    email?: string;
    remiseriaId?: string;
    vehiculoIds?: string[];
  }): Promise<ApiResponse<any>> => {
    try {
      const response = data.id || data.nombreActual
        ? await api.put('/vehiculos/propietarios', data)
        : await api.post('/vehiculos/propietarios', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al guardar propietario',
      };
    }
  },

  getAll: async (): Promise<ApiResponse<Vehiculo[]>> => {
    try {
      const response = await api.get('/vehiculos');
      return handleApiResponse<Vehiculo[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar vehículos',
      };
    }
  },

  getByRemiseria: async (remiseriaId: string): Promise<ApiResponse<Vehiculo[]>> => {
    try {
      const response = await api.get(`/vehiculos/remiseria/${remiseriaId}`);
      return handleApiResponse<Vehiculo[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar vehículos',
      };
    }
  },

  getById: async (id: string): Promise<ApiResponse<Vehiculo>> => {
    try {
      const response = await api.get(`/vehiculos/${id}`);
      return handleApiResponse<Vehiculo>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar vehículo',
      };
    }
  },

  create: async (data: CreateVehiculoData): Promise<ApiResponse<Vehiculo>> => {
    try {
      const response = await api.post('/vehiculos', data);
      return handleApiResponse<Vehiculo>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al crear vehículo',
      };
    }
  },

  update: async (id: string, data: UpdateVehiculoData): Promise<ApiResponse<Vehiculo>> => {
    try {
      const response = await api.put(`/vehiculos/${id}`, data);
      return handleApiResponse<Vehiculo>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar vehículo',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/vehiculos/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar vehículo',
      };
    }
  },

  updateStatus: async (id: string, estado: 'ACTIVO' | 'MANTENIMIENTO' | 'INACTIVO'): Promise<ApiResponse<Vehiculo>> => {
    try {
      const response = await api.patch(`/vehiculos/${id}/status`, { estado });
      return handleApiResponse<Vehiculo>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cambiar estado del vehículo',
      };
    }
  },
};

// App Usage Tracking
export const appUsageService = {
  track: async (action: string, details?: any) => {
    try {
      const token =
        (typeof window !== 'undefined' && sessionStorage.getItem('interno_accessToken')) ||
        localStorage.getItem('interno_accessToken');
      if (!token) return { success: false, message: 'No hay token de acceso' };

      const response = await fetch(`${getApiBaseUrl()}/app-usage/track`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action, details })
      });

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Error tracking app usage:', error);
      return { success: false, message: 'Error al registrar uso' };
    }
  },

  getStats: async (period: string = '7d') => {
    try {
      const token =
        (typeof window !== 'undefined' && sessionStorage.getItem('interno_accessToken')) ||
        localStorage.getItem('interno_accessToken');
      if (!token) return { success: false, message: 'No hay token de acceso' };

      const response = await fetch(`${getApiBaseUrl()}/app-usage/stats?period=${period}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Error getting app usage stats:', error);
      return { success: false, message: 'Error al obtener estadísticas' };
    }
  }
};

// Servicios para clientes (registro y perfil)
export const clienteAuthService = {
  loginCliente: async (identificador: string, pin?: string, password?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/auth/cliente/login', { identificador, pin, password });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Error al iniciar sesión',
        data: error.response?.data,
      };
    }
  },

  solicitarCodigo: async (identificador: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/auth/cliente/solicitar-codigo', { identificador });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Error al solicitar código por WhatsApp',
      };
    }
  },

  verificarCodigo: async (identificador: string, codigo: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/auth/cliente/verificar-codigo', { identificador, codigo });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Código inválido o expirado',
      };
    }
  },

  registroExpress: async (data: { dni: string; nombre: string; apellido?: string; telefono: string; pin?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/auth/cliente/registro-express', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'Error en el registro express',
      };
    }
  },

  register: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/cliente/register', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error en el registro',
      };
    }
  },

  verificarDni: async (dni: string): Promise<ApiResponse<any>> => {
    try {
      const cleanDni = dni.replace(/\D/g, '');
      const response = await api.get(`/auth/verificar-dni/${cleanDni}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.error || error.response?.data?.message || 'No se pudo verificar el DNI en ARCA / AFIP',
      };
    }
  },

  getProfile: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/cliente/profile');
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar perfil',
      };
    }
  },

  updateProfile: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.put('/cliente/profile', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar perfil',
      };
    }
  },

  buscarClientePorDni: async (dni: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/cliente/buscar-dni/${dni}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al buscar cliente',
      };
    }
  }
};

// Cargos de pasajeros por cancelación / ausencia (dueño y coordinador)
// Resumen mensual para facturarle a cada remisería (solo ADMIN)
export interface ResumenFacturacion {
  mes: string;
  abonoFijoUsd: number;
  porcentaje: number;
  remiserias: { remiseriaId: string; nombre: string; viajes: number; totalViajes: number; comision: number }[];
}

export const facturacionAdminService = {
  resumen: async (mes: string): Promise<ApiResponse<ResumenFacturacion>> => {
    try {
      const response = await api.get('/admin/facturacion', { params: { mes } });
      return handleApiResponse<ResumenFacturacion>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.error || 'No se pudo cargar el resumen' };
    }
  },
};

export interface R2FolderStats {
  objetos: number;
  bytes: number;
}

export interface R2AdminStats {
  r2: {
    configurado: boolean;
    bucketName: string;
    publicUrl: string;
    limiteGratisBytes: number;
    totalObjetos: number;
    totalBytes: number;
    libreBytes: number;
    porcentajeUsado: number;
    error?: string;
    porCarpeta: {
      clientes: R2FolderStats;
      choferes: R2FolderStats;
      vouchersArt: R2FolderStats;
      otros: R2FolderStats;
    };
  };
  cuentas: {
    clientes: {
      total: number;
      conFotoR2: number;
      conFotoBase64: number;
      conFotoTotal: number;
      sinFoto: number;
    };
    choferes: {
      total: number;
      conFotoR2: number;
      conFotoBase64: number;
      conFotoTotal: number;
      sinFoto: number;
    };
    vouchersArt: {
      total: number;
      enR2: number;
      enBase64: number;
    };
  };
  generadoEn: string;
}

export const r2AdminService = {
  obtenerStats: async (): Promise<ApiResponse<R2AdminStats>> => {
    try {
      const response = await api.get('/admin/r2/stats');
      return handleApiResponse<R2AdminStats>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.error || 'No se pudieron obtener las estadísticas de R2' };
    }
  },
};

export const cargosPasajerosService = {
  listar: async (params: { estado: 'PENDIENTE' | 'COBRADA'; q?: string }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/deudas-cancelacion', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al cargar los cargos' };
    }
  },

  // El pasajero pagó en la agencia
  cobrarEnAgencia: async (deudaId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/deudas-cancelacion/${deudaId}/cobrar-agencia`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al registrar el cobro' };
    }
  },

  // Solo el dueño: anular un cargo que el pasajero todavía no pagó
  anular: async (deudaId: string, motivo: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/deudas-cancelacion/${deudaId}/anular`, { motivo });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al anular el cargo' };
    }
  },
};

// Servicios para coordinadores
const sesionesLugares: Record<string, string> = {};
function tokenSesionLugares(campo: string): string {
  if (!sesionesLugares[campo]) {
    sesionesLugares[campo] =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
  return sesionesLugares[campo];
}

export const coordinadorDashboardService = {
  // Viajes
  getViajesEnCurso: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/viajes/en-curso');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar viajes en curso',
      };
    }
  },

  getViajesSinAsignar: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/viajes/sin-asignar');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar viajes sin asignar',
      };
    }
  },

  getViajesReservados: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/reservas');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar viajes reservados',
      };
    }
  },

  getViajesHistorial: async (params?: {
    estado?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    choferId?: string;
    vehiculoId?: string;
    limit?: number;
  }): Promise<ApiResponse<any[]>> => {
    try {
      const queryParams = new URLSearchParams();
      if (params?.estado) queryParams.append('estado', params.estado);
      if (params?.fechaDesde) queryParams.append('fechaDesde', params.fechaDesde);
      if (params?.fechaHasta) queryParams.append('fechaHasta', params.fechaHasta);
      if (params?.choferId) queryParams.append('choferId', params.choferId);
      if (params?.vehiculoId) queryParams.append('vehiculoId', params.vehiculoId);
      if (params?.limit) queryParams.append('limit', params.limit.toString());
      const query = queryParams.toString() ? `?${queryParams.toString()}` : '';

      const response = await api.get(`/coordinator-dashboard/viajes/historial${query}`);
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar historial de viajes',
      };
    }
  },

  createViaje: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/viajes', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        code: error.response?.data?.code,
        message: error.response?.data?.message || 'Error al crear viaje',
      };
    }
  },

  asignarViaje: async (
    viajeId: string,
    data: { choferId: string; vehiculoId?: string; forzarBloqueo?: boolean }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/viajes/${viajeId}/asignar`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        code: error.response?.data?.code,
        message: error.response?.data?.message || 'Error al asignar el viaje',
      };
    }
  },

  actualizarEstadoViaje: async (
    viajeId: string,
    estado: string
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/viajes/${viajeId}/estado`, { estado });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar estado del viaje',
      };
    }
  },

  createCliente: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/clientes', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al crear cliente',
      };
    }
  },

  calcularPrecio: async (
    origen: string,
    destino: string,
    coords?: {
      latOrigen?: number;
      lonOrigen?: number;
      latDestino?: number;
      lonDestino?: number;
      artEmpresaId?: string;
      clienteId?: string;
      esViajeLocal?: boolean;
      cobrarDesdeBase?: boolean;
      remiseriaId?: string;
      conRetorno?: boolean;
    }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/viajes/calcular-precio', { 
        origen, 
        destino,
        latOrigen: coords?.latOrigen,
        lonOrigen: coords?.lonOrigen,
        latDestino: coords?.latDestino,
        lonDestino: coords?.lonDestino,
        artEmpresaId: coords?.artEmpresaId,
        clienteId: coords?.clienteId,
        esViajeLocal: coords?.esViajeLocal,
        cobrarDesdeBase: coords?.cobrarDesdeBase,
        remiseriaId: coords?.remiseriaId,
        conRetorno: coords?.conRetorno
      });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al calcular precio',
      };
    }
  },

  geocode: async (q: string): Promise<ApiResponse<any>> => {
    const queryString = (q || '').trim();
    if (queryString.length < 3) return { success: true, data: [] };
    try {
      const response = await api.get('/coordinator-dashboard/geocode', {
        params: { q: queryString },
        timeout: 6000,
      });
      const res = handleApiResponse<any[]>(response);
      if (res.success && Array.isArray(res.data) && res.data.length > 0) {
        return res;
      }
    } catch {
      // Si el backend no responde o demora, se usa Photon directo desde el navegador
    }

    try {
      const hasCity = /chivilcoy|buenos aires|bragado|suipacha|alberti|25 de mayo|veinticinco de mayo|caba|capital federal|palermo|la plata|lujan|luján|mercedes/i.test(
        queryString
      );
      const searchQ = hasCity ? queryString : `${queryString}, Chivilcoy`;
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
        searchQ
      )}&lat=-34.8968&lon=-60.0190&limit=5`;
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) return { success: true, data: [] };
      const json = await r.json();
      if (!Array.isArray(json?.features)) return { success: true, data: [] };
      const data = json.features
        .filter((f: any) => {
          const c = (f?.properties?.countrycode || f?.properties?.country || '').toLowerCase();
          return !c || c === 'ar' || c.includes('argentina');
        })
        .map((f: any) => {
          const p = f.properties || {};
          const coords = f.geometry?.coordinates || [];
          const road = p.street || p.name || '';
          const house_number = p.housenumber || '';
          const city = p.city || p.town || p.locality || p.county || p.state || '';
          const state = p.state || 'Buenos Aires';
          return {
            lat: coords[1] !== undefined ? String(coords[1]) : '',
            lon: coords[0] !== undefined ? String(coords[0]) : '',
            display_name: [road, house_number, city, state].filter(Boolean).join(', '),
            address: { road, house_number, city, state },
          };
        })
        .filter((item: any) => item.lat && item.lon && item.display_name);
      return { success: true, data };
    } catch {
      return { success: false, message: 'Error al buscar direcciones' };
    }
  },

  reverseGeocode: async (lat: number, lon: number): Promise<string | null> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const url = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&limit=1`;
      const r = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (!r.ok) return null;
      const json = await r.json();
      const feat = Array.isArray(json?.features) ? json.features[0] : null;
      if (!feat) return null;
      const p = feat.properties || {};
      const road = p.street || p.name || '';
      const houseNumber = p.housenumber || '';
      const city = p.city || p.town || p.locality || p.county || '';
      const streetPart = [road, houseNumber].filter(Boolean).join(' ').trim();
      const full = [streetPart, city].filter(Boolean).join(', ').trim();
      return full || null;
    } catch {
      return null;
    }
  },

  buscarSugerencias: async (q: string, campo = 'general'): Promise<ApiResponse<any[]>> => {
    const texto = (q || '').trim();
    if (texto.length < 3) return { success: true, data: [] };
    try {
      const response = await api.get('/coordinator-dashboard/sugerencias', {
        params: { q: texto, sesion: tokenSesionLugares(campo) },
        timeout: 6000,
      });
      const res = handleApiResponse<any[]>(response);
      if (res.success && Array.isArray(res.data) && res.data.length > 0) return res;
    } catch {
      // Si el servidor no responde o no devuelve sugerencias, usar respaldo de geocode
    }
    return coordinadorDashboardService.geocode(texto);
  },

  completarSugerencia: async (s: any, campo = 'general'): Promise<any | null> => {
    if (!s) return null;
    if (!s.place_id || (s.lat && s.lon)) return s;
    try {
      const response = await api.get('/coordinator-dashboard/sugerencias/detalle', {
        params: { id: s.place_id, sesion: sesionesLugares[campo] },
        timeout: 6000,
      });
      const res = handleApiResponse<any>(response);
      delete sesionesLugares[campo];
      if (res.success && res.data?.lat && res.data?.lon) {
        return { ...s, lat: res.data.lat, lon: res.data.lon };
      }
    } catch {
      // Continuar con respaldo de geocode
    }
    const alt = await coordinadorDashboardService.geocode(s.display_name).catch(() => null);
    const primero = alt && alt.success && Array.isArray(alt.data) ? alt.data[0] : null;
    return primero?.lat && primero?.lon ? { ...s, lat: primero.lat, lon: primero.lon } : s;
  },

  createReserva: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/reservas', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        code: error.response?.data?.code,
        message: error.response?.data?.message || 'Error al crear reserva',
      };
    }
  },

  updateReserva: async (id: string, data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/reservas/${id}`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        code: error.response?.data?.code,
        message: error.response?.data?.message || 'Error al actualizar reserva',
      };
    }
  },

  deleteReserva: async (id: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.delete(`/coordinator-dashboard/reservas/${id}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar reserva',
      };
    }
  },

  // Datos de la Remisería asignada al coordinador
  getMiRemiseria: async (): Promise<ApiResponse<Remiseria>> => {
    try {
      const response = await api.get('/coordinator-dashboard/mi-remiseria');
      return handleApiResponse<Remiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar datos de la remisería',
      };
    }
  },

  // Mapa y ubicaciones
  getVehiculosTiempoReal: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/vehiculos/tiempo-real');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar ubicaciones',
      };
    }
  },

  getChoferesTiempoReal: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/choferes/tiempo-real');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar choferes',
      };
    }
  },

  enviarMensajeChoferes: async (data: {
    mensaje: string;
    choferIds?: string[];
    todos?: boolean;
  }): Promise<ApiResponse<{ totalDestinatarios?: number }>> => {
    try {
      const response = await api.post('/coordinator-dashboard/choferes/mensaje', data);
      return handleApiResponse<{ totalDestinatarios?: number }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al enviar mensaje a choferes',
      };
    }
  },

  // Reportes
  getReportes: async (periodo: string = 'hoy'): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/coordinator-dashboard/reportes?periodo=${periodo}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar reportes',
      };
    }
  },

  // Estadísticas del dashboard
  getDashboardStats: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/coordinator-dashboard/stats');
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar estadísticas',
      };
    }
  },

  getLiquidacionesPendientes: async (choferId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/coordinator-dashboard/liquidaciones/pendientes/${choferId}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar liquidaciones pendientes',
      };
    }
  },

  crearLiquidacion: async (payload: {
    choferId: string;
    combustible: number;
    observaciones?: string;
    metodoPagoChofer?: 'EFECTIVO' | 'TRANSFERENCIA' | 'AMBOS';
    montoEfectivo?: number;
    montoTransferencia?: number;
    quienPagaSaldoAFavor?: 'COORDINADOR' | 'PENDIENTE_DUENIO' | 'PAGADO_DUENIO';
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/liquidaciones/crear', payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al registrar liquidación',
      };
    }
  },

  getResumenCoordinador: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/coordinator-dashboard/liquidaciones/resumen-coordinador');
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar resumen del turno',
      };
    }
  },

  getHistorialDuenio: async (params?: { summary?: boolean; limit?: number }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/liquidaciones/duenio/historial', {
        params: params
          ? {
              ...(params.summary ? { summary: 'true' } : {}),
              ...(params.limit ? { limit: params.limit } : {}),
            }
          : undefined,
      });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar historial de liquidaciones',
      };
    }
  },

  getHistorialChofer: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/liquidaciones/chofer/historial');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar historial de liquidaciones del chofer',
      };
    }
  },

  marcarRecepcionLiquidacion: async (
    liquidacionId: string,
    payload: {
      dineroRecibido: boolean;
      metodoEntregaDuenio?: 'COORDINADOR' | 'CHOFER_MANO' | 'TRANSFERENCIA';
      notasRecepcion?: string;
    }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/liquidaciones/${liquidacionId}/recepcion`, payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al registrar recepción del dinero',
      };
    }
  },

  // Despacho Óptimo por Lotes (Batch Matching tipo Uber)
  getDespachoOptimo: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/coordinator-dashboard/despacho-optimo');
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al calcular lote óptimo',
      };
    }
  },

  getReportesMetricas: async (periodo: 'hoy' | 'ayer' | 'semana' | 'mes' = 'hoy'): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/coordinator-dashboard/reportes-metricas', {
        params: { periodo },
      });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar reportes y métricas',
      };
    }
  },

  getClientesCuentaCorriente: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/clientes/cuentas-corrientes');
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener empresas/cuentas corrientes',
      };
    }
  },

  aplicarDespachoOptimo: async (matches: Array<{ viajeId: string; choferId: string; vehiculoId?: string | null }>): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/despacho-optimo/aplicar', { matches });
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al aplicar asignaciones en lote',
      };
    }
  },

  // Tabla de choferes libres: ver el orden actual y acomodarlo a mano
  obtenerTablaChoferes: async (): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/tabla-choferes');
      return response.data;
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'No se pudo cargar la tabla' };
    }
  },

  guardarOrdenTablaChoferes: async (choferIds: string[]): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.put('/coordinator-dashboard/tabla-choferes/orden', { choferIds });
      return response.data;
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'No se pudo guardar el orden' };
    }
  },

  // Acceso del pasajero a la app: consultar, corregir correo o resetear PIN
  consultarAccesoCliente: async (dni: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/coordinator-dashboard/clientes/acceso/${encodeURIComponent(dni)}`);
      return response.data;
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'No se encontró el cliente' };
    }
  },

  actualizarAccesoCliente: async (dni: string, data: { email?: string; resetearPin?: boolean }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/clientes/acceso/${encodeURIComponent(dni)}`, data);
      return response.data;
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'No se pudo actualizar el cliente' };
    }
  },

  // 1. Búsqueda predictiva de pasajeros habituales por teléfono o nombre
  searchClientesPredictivo: async (q: string): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get(`/coordinator-dashboard/clientes/predictivo?q=${encodeURIComponent(q)}`);
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al buscar clientes',
      };
    }
  },

  // 2. Carga ultrarrápida de viaje telefónico (< 5s)
  crearViajeExpress: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/viajes/express', data);
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        code: error.response?.data?.code,
        message: error.response?.data?.message || 'Error al crear viaje express',
      };
    }
  },

  // 3. Reasignación rápida de móvil en caliente (1 clic)
  reasignarViaje: async (id: string, data: { nuevoChoferId: string; nuevoVehiculoId?: string; motivo?: string; forzarBloqueo?: boolean }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/viajes/${id}/reasignar`, data);
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        code: error.response?.data?.code,
        message: error.response?.data?.message || 'Error al reasignar el viaje',
      };
    }
  },

  // 4. Auditoría de cancelaciones
  getAuditoriaCancelaciones: async (params?: { fechaDesde?: string; fechaHasta?: string; canceladoPor?: string }): Promise<ApiResponse<any>> => {
    try {
      const query = new URLSearchParams(params as any).toString();
      const response = await api.get(`/coordinator-dashboard/auditoria/cancelaciones${query ? `?${query}` : ''}`);
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener auditoría de cancelaciones',
      };
    }
  },

  getAuditoriaAppChoferes: async (dias = 7): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/auditoria/app-choferes', {
        params: { dias },
      });
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener auditoría de app de choferes',
      };
    }
  },

  // 5. Configuración de tarifas especiales (Lluvia, Nocturna, Feriado)
  getConfiguracionTarifas: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/coordinator-dashboard/tarifas');
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener tarifas',
      };
    }
  },

  updateConfiguracionTarifas: async (data: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch('/coordinator-dashboard/tarifas', data);
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar tarifas',
      };
    }
  },

  // 6. Estado de Atención de la Central (Abierta / Pausada por tormenta, calles intransitables, etc.)
  getEstadoAtencionCentral: async (): Promise<
    ApiResponse<{
      remiseriaId: string;
      nombreFantasia: string;
      agenciaAbierta: boolean;
      mensajeCierre: string;
      cierreAutomaticoFiestas: boolean;
      estadoOperativo?: any;
    }>
  > => {
    try {
      const response = await api.get('/coordinator-dashboard/estado-atencion');
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al consultar estado de la central',
      };
    }
  },

  updateEstadoAtencionCentral: async (data: {
    agenciaAbierta?: boolean;
    mensajeCierre?: string;
    cierreAutomaticoFiestas?: boolean;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch('/coordinator-dashboard/estado-atencion', data);
      return response.data;
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar estado de la central',
      };
    }
  },

  // 7. Alertas pendientes de liquidaciones y cierres para el Dueño
  getAlertasPendientesDuenio: async (): Promise<ApiResponse<AlertasPendientesDuenioResponse>> => {
    try {
      const response = await api.get('/coordinator-dashboard/liquidaciones/duenio/alertas-pendientes');
      return handleApiResponse<AlertasPendientesDuenioResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al consultar alertas pendientes',
      };
    }
  },

  // 8. Cotizaciones de Larga Distancia (>= 20 km)
  getCotizacionesLargaDistanciaPendientes: async (): Promise<ApiResponse<CotizacionLargaDistancia[]>> => {
    try {
      const response = await api.get('/coordinator-dashboard/cotizaciones-larga-distancia/pendientes');
      return handleApiResponse<CotizacionLargaDistancia[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener cotizaciones de larga distancia',
      };
    }
  },

  responderCotizacionLargaDistancia: async (
    id: string,
    payload: { precio: number; notasCoordinador?: string; mandadoPagoCompra?: string }
  ): Promise<ApiResponse<CotizacionLargaDistancia>> => {
    try {
      const response = await api.post(`/coordinator-dashboard/cotizaciones-larga-distancia/${id}/responder`, payload);
      return handleApiResponse<CotizacionLargaDistancia>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al guardar y notificar cotización',
      };
    }
  },

  cancelarCotizacionLargaDistancia: async (
    id: string,
    payload?: { motivo?: string }
  ): Promise<ApiResponse<CotizacionLargaDistancia>> => {
    try {
      const response = await api.post(`/coordinator-dashboard/cotizaciones-larga-distancia/${id}/cancelar`, payload || {});
      return handleApiResponse<CotizacionLargaDistancia>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cancelar cotización',
      };
    }
  },

  listarLugares: async (): Promise<ApiResponse<{ guardados: any[]; base: any[] }>> => {
    try {
      const response = await api.get('/coordinator-dashboard/lugares');
      return handleApiResponse<{ guardados: any[]; base: any[] }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar lugares',
      };
    }
  },

  resolverLinkLugar: async (
    link: string
  ): Promise<ApiResponse<{ nombre: string; direccion: string; latitud: number; longitud: number; linkMaps: string }>> => {
    try {
      const response = await api.post('/coordinator-dashboard/lugares/resolver-link', { link });
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'No pudimos leer ese link de Google Maps',
      };
    }
  },

  crearLugar: async (payload: {
    nombre: string;
    alias?: string;
    direccion: string;
    rubro?: string;
    latitud: number;
    longitud: number;
    linkMaps?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/coordinator-dashboard/lugares', payload);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al guardar el lugar',
      };
    }
  },

  actualizarLugar: async (
    id: string,
    payload: { nombre: string; alias?: string; direccion: string; rubro?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/coordinator-dashboard/lugares/${id}`, payload);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar el lugar',
      };
    }
  },

  eliminarLugar: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/coordinator-dashboard/lugares/${id}`);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar el lugar',
      };
    }
  },
};

// Servicios de reportes para el Dueño

export const duenioReportesService = {
  getMisRemiserias: async (): Promise<ApiResponse<{ id: string; nombre: string }[]>> => {
    try {
      const response = await api.get('/reportes/mis-remiserias');
      return handleApiResponse<{ id: string; nombre: string }[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar remiserías del dueño',
      };
    }
  },

  getInformeDiario: async (remiseriaId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/reportes/diario', { params: { remiseriaId } });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar informe diario',
      };
    }
  },

  getInformeSemanal: async (remiseriaId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/reportes/semanal', { params: { remiseriaId } });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar informe semanal',
      };
    }
  },

  getInformeMensual: async (remiseriaId?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get('/reportes/mensual', { params: { remiseriaId } });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar informe mensual',
      };
    }
  },

  getInformeChoferes: async (remiseriaId?: string): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/reportes/choferes', { params: { remiseriaId } });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cargar liquidación de choferes',
      };
    }
  },
};

// Servicios del cliente

export const clienteService = {
  // Solicitud de viaje
  solicitarViaje: async (data: SolicitudViajeData): Promise<ApiResponse<ViajeCliente>> => {
    try {
      const response = await api.post('/cliente/viajes/solicitar', data);
      return handleApiResponse<ViajeCliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'solicitar tu remís', true),
      };
    }
  },

  // Cálculo de precio
  calcularPrecio: async (
    origen: string,
    destino: string,
    latitudOrigen?: number,
    longitudOrigen?: number,
    latitudDestino?: number,
    longitudDestino?: number,
    paradas?: Array<{ direccion: string; lat?: number; lon?: number }>,
    clienteId?: string,
    metodoPago?: string
  ): Promise<ApiResponse<CalculoPrecioData & { esTarifaDiferenciada?: boolean }>> => {
    try {
      const response = await api.post('/cliente/viajes/calcular-precio', {
        origen,
        destino,
        latitudOrigen,
        longitudOrigen,
        latitudDestino,
        longitudDestino,
        paradas,
        clienteId,
        metodoPago
      });
      return handleApiResponse<CalculoPrecioData & { esTarifaDiferenciada?: boolean }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'cotizar el viaje', true),
      };
    }
  },

  // Crear reserva
  crearReserva: async (data: ReservaClienteData): Promise<ApiResponse<ReservaCliente>> => {
    try {
      const response = await api.post('/cliente/reservas', data);
      return handleApiResponse<ReservaCliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'confirmar tu reserva', true),
      };
    }
  },

  // Obtener viajes del cliente
  getViajes: async (): Promise<ApiResponse<ViajeCliente[]>> => {
    try {
      const response = await api.get('/cliente/viajes');
      return handleApiResponse<ViajeCliente[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'cargar tus viajes', false),
      };
    }
  },

  // Obtener reservas del cliente
  getReservas: async (): Promise<ApiResponse<ReservaCliente[]>> => {
    try {
      const response = await api.get('/cliente/reservas');
      return handleApiResponse<ReservaCliente[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'cargar tus reservas', false),
      };
    }
  },

  // Cancelar viaje con motivo opcional
  cancelarViaje: async (viajeId: string, motivo?: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/cliente/viajes/${viajeId}/cancelar`, { motivo });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'cancelar el viaje', true),
      };
    }
  },

  // Calificar viaje completado
  calificarViaje: async (
    viajeId: string,
    data: { estrellasChofer: number; estrellasVehiculo: number; tags?: string[]; comentario?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/cliente/viajes/${viajeId}/calificar`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'enviar tu calificación', false),
      };
    }
  },

  // Agregar parada intermedia dinámicamente
  agregarParada: async (
    viajeId: string,
    data: { direccion: string; lat?: number; lon?: number }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/cliente/viajes/${viajeId}/paradas`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'agregar la parada', true),
      };
    }
  },

  // Botón SOS de emergencia
  enviarAlertaSOS: async (viajeId: string, coords?: { lat: number; lon: number }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/cliente/viajes/${viajeId}/sos`, coords || {});
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: formatEmergencyError(error, 'emitir alerta SOS', true),
      };
    }
  },

  // Obtener datos públicos de tracking en tiempo real
  getViajeTracking: async (token: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/cliente/tracking/${token}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al consultar tracking',
      };
    }
  },

  // Cancelar reserva
  cancelarReserva: async (reservaId: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.patch(`/cliente/reservas/${reservaId}/cancelar`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cancelar reserva',
      };
    }
  },

  // Obtener ubicación actual
  getUbicacionActual: async (lat?: number, lng?: number): Promise<ApiResponse<{ lat: number; lng: number; direccion: string }>> => {
    try {
      const url = (lat !== undefined && lng !== undefined)
        ? `/cliente/ubicacion-actual?lat=${lat}&lng=${lng}`
        : '/cliente/ubicacion-actual';
      const response = await api.get(url);
      return handleApiResponse<{ lat: number; lng: number; direccion: string }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener ubicación',
      };
    }
  },

  // Obtener disponibilidad de vehículos y demora estimada
  getDisponibilidad: async (): Promise<
    ApiResponse<{
      hayAutosDisponibles: boolean;
      autosDisponibles: number;
      autosEnViaje: number;
      choferesConectados: number;
      totalVehiculosActivos: number;
      viajesPendientes: number;
      todosOcupados: boolean;
      demoraMin: number;
      demoraMax: number;
    }>
  > => {
    try {
      const response = await api.get('/cliente/disponibilidad');
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al consultar disponibilidad',
      };
    }
  },

  // Perfil del cliente
  getProfile: async (): Promise<ApiResponse<Cliente>> => {
    try {
      const response = await api.get('/cliente/profile');
      return handleApiResponse<Cliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener perfil',
      };
    }
  },

  updateProfile: async (data: any): Promise<ApiResponse<Cliente>> => {
    try {
      const response = await api.put('/cliente/profile', data);
      return handleApiResponse<Cliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar perfil',
      };
    }
  },
};

// Servicio para gestión de ART y Facturación Corporativa
export const artEmpresaService = {
  getAll: async (params?: { remiseriaId?: string; activas?: boolean }): Promise<ApiResponse<ArtEmpresa[]>> => {
    try {
      const response = await api.get('/art-empresas', { params });
      return handleApiResponse<ArtEmpresa[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener ARTs',
      };
    }
  },

  getById: async (id: string): Promise<ApiResponse<ArtEmpresa>> => {
    try {
      const response = await api.get(`/art-empresas/${id}`);
      return handleApiResponse<ArtEmpresa>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener detalle de ART',
      };
    }
  },

  create: async (data: CreateArtEmpresaData): Promise<ApiResponse<ArtEmpresa>> => {
    try {
      const response = await api.post('/art-empresas', data);
      return handleApiResponse<ArtEmpresa>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al crear ART',
      };
    }
  },

  update: async (id: string, data: UpdateArtEmpresaData): Promise<ApiResponse<ArtEmpresa>> => {
    try {
      const response = await api.put(`/art-empresas/${id}`, data);
      return handleApiResponse<ArtEmpresa>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar ART',
      };
    }
  },

  toggleActivo: async (id: string): Promise<ApiResponse<ArtEmpresa>> => {
    try {
      const response = await api.patch(`/art-empresas/${id}/toggle-activo`);
      return handleApiResponse<ArtEmpresa>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al alternar estado de ART',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.delete(`/art-empresas/${id}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al eliminar ART',
      };
    }
  },

  getFacturacion: async (params?: {
    artEmpresaId?: string;
    desde?: string;
    hasta?: string;
    estado?: string;
    remiseriaId?: string;
  }): Promise<ApiResponse<FacturacionArtResponse>> => {
    try {
      const response = await api.get('/art-empresas/facturacion', { params });
      return handleApiResponse<FacturacionArtResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener reporte de facturación',
      };
    }
  },

  asignarViajeArt: async (
    viajeId: string,
    data: { artEmpresaId?: string | null; numeroSiniestro?: string; recalcularTarifa?: boolean }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/asignar`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al asignar viaje a ART',
      };
    }
  },

  crearViajeArt: async (data: CrearViajeArtData): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/art-empresas/viajes/programar', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al crear y asignar viaje de ART',
      };
    }
  },

  configurarPortalExterno: async (
    artId: string,
    payload: {
      portalExternoActivo: boolean;
      portalExternoEmail: string;
      portalExternoPassword?: string;
      portalExternoEmailAlerta?: string;
      portalExternoUrl?: string;
      portalExternoTipo?: 'FELEVAL' | 'SIMAR2';
    }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.put(`/art-empresas/${artId}/portal-config`, payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al guardar configuración del portal',
      };
    }
  },

  sincronizarPortalExterno: async (artId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/art-empresas/${artId}/portal-sync`, {}, { timeout: 60000 });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al sincronizar viajes desde el portal',
        data: error.response?.data?.data,
      };
    }
  },

  getViajesProgramados: async (params?: { estado?: string; fechaDesde?: string; choferId?: string }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/art-empresas/viajes/programados', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener viajes de ART programados',
      };
    }
  },

  // 1. Reasignar chofer por avería antes de salir (o asignar chofer por primera vez desde módulo ART)
  reasignarChofer: async (viajeId: string, data: { nuevoChoferId: string; motivo?: string; horaSalidaChofer?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/reasignar-chofer`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al reasignar chofer',
      };
    }
  },

  // 2. Auxilio mecánico y trasbordo en viaje (rotura de vehículo en recorrido)
  auxilioMecanico: async (viajeId: string, data: {
    nuevoChoferId: string;
    puntoTrasbordo: string;
    kmChoferInicial?: number;
    pagaChoferInicial?: number;
    observaciones?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/art-empresas/viajes/${viajeId}/auxilio-mecanico`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al registrar auxilio mecánico',
      };
    }
  },

  // 3. Modificar o anular número de siniestro por error de tipeo de la ART
  modificarSiniestro: async (viajeId: string, data: { nuevoNumeroSiniestro: string; motivo?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/siniestro`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar siniestro',
      };
    }
  },

  anularSiniestro: async (viajeId: string, data: { motivo?: string; numeroSiniestroNuevo?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/art-empresas/viajes/${viajeId}/anular-siniestro`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al anular siniestro',
      };
    }
  },

  // 4. Coordinación y contacto con el paciente (confirmado, desistimiento, etc.)
  actualizarCoordinacionPaciente: async (viajeId: string, data: {
    estadoCoordinacion: 'PENDIENTE_CONTACTO' | 'CONFIRMADO' | 'RECHAZADO_POR_PACIENTE' | 'NO_RESPONDE';
    motivoRechazo?: string;
    observaciones?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/coordinacion-paciente`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar coordinación',
      };
    }
  },

  // 5. Período actual de facturación de la ART (semanal, quincenal, mensual)
  getPeriodoActual: async (artId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/art-empresas/${artId}/periodo-actual`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener período de ART',
      };
    }
  },

  // 6. Peajes pagados por el chofer
  actualizarPeajes: async (viajeId: string, data: { montoPeajes: number; observacionesPeaje?: string }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/peajes`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar peajes',
      };
    }
  },

  actualizarKilometraje: async (
    viajeId: string,
    data: { kilometraje: number; recalcularImportes?: boolean; aplicarATodosIguales?: boolean }
  ): Promise<ApiResponse<any> & { actualizadosMasivos?: number }> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/kilometraje`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar kilometraje',
      };
    }
  },

  cancelarEnOrigen: async (
    viajeId: string,
    data: { modalidadKm: 'MITAD_VIAJE' | 'BASE_A_ORIGEN' | 'MANUAL'; kilometraje?: number; motivo?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/art-empresas/viajes/${viajeId}/cancelar-en-origen`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al registrar cancelación en origen',
      };
    }
  },

  actualizarEspera: async (viajeId: string, minutosEspera: number): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/espera`, { minutosEspera });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar tiempo de espera',
      };
    }
  },

  subirVoucher: async (viajeId: string, voucherBase64: string | null): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/viajes/${viajeId}/voucher`, { voucherBase64 });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al guardar voucher',
      };
    }
  },

  descargarVouchersZip: async (params: { artEmpresaId?: string; desde?: string; hasta?: string }) => {
    try {
      const query = new URLSearchParams();
      if (params.artEmpresaId && params.artEmpresaId !== 'all') query.append('artEmpresaId', params.artEmpresaId);
      if (params.desde) query.append('desde', params.desde);
      if (params.hasta) query.append('hasta', params.hasta);
      const response = await api.get(`/art-empresas/vouchers/descargar?${query.toString()}`, {
        responseType: 'blob',
      });
      return { success: true, blob: response.data as Blob };
    } catch (error: any) {
      let message = 'No hay vouchers para descargar en el período seleccionado';
      if (error?.response?.data instanceof Blob) {
        try {
          const text = await error.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.message) message = parsed.message;
        } catch {}
      }
      return { success: false, message };
    }
  },

  // 7. Cierres de facturación y control riguroso de cobranzas
  getCierresFacturacion: async (params?: { artEmpresaId?: string; estado?: string }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/art-empresas/cierres/listar', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener cierres de facturación',
      };
    }
  },

  generarCierreFacturacion: async (data: {
    artEmpresaId: string;
    fechaDesde: string;
    fechaHasta: string;
    periodoTipo?: string;
    observaciones?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/art-empresas/cierres/generar', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al generar cierre de facturación',
      };
    }
  },

  registrarFacturaCierre: async (id: string, data: {
    numeroFactura: string;
    fechaEmision?: string;
    fechaEnvioFactura?: string;
    observaciones?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/cierres/${id}/factura`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al registrar factura',
      };
    }
  },

  marcarCierreCobrado: async (id: string, data: {
    fechaCobro?: string;
    metodoCobro?: string;
    comprobanteCobroUrl?: string;
    observaciones?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/art-empresas/cierres/${id}/cobro`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al registrar cobro',
      };
    }
  },

  anularCierreFacturacion: async (id: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.delete(`/art-empresas/cierres/${id}`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al anular cierre',
      };
    }
  }
};

// Servicio exclusivo del Dueño para Clientes y Cuenta Corriente
export const duenioClienteService = {
  crearEmpresa: async (data: {
    nombre: string;
    cuit: string;
    codigoUnico: string;
    telefono?: string;
    direccion?: string;
    observaciones?: string;
    pin?: string;
    tipoTarifa?: 'LISTA_NORMAL' | 'PERSONALIZADA';
    tarifaPrecioTramo?: number;
    tarifaValorKm?: number;
    tarifaValorHoraEspera?: number;
    pagaChoferTipo?: 'LISTA_NORMAL' | 'PERSONALIZADO';
    choferPrecioTramo?: number;
    choferValorKm?: number;
    choferValorHoraEspera?: number;
    adminDni: string;
    adminNombre?: string;
    adminApellido?: string;
    adminTelefono?: string;
  }): Promise<ApiResponse<Cliente>> => {
    try {
      const response = await api.post('/duenios/clientes/empresa', data);
      return handleApiResponse<Cliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al crear empresa',
      };
    }
  },

  getClientes: async (params?: { q?: string; filtroCC?: string }): Promise<ApiResponse<Cliente[]>> => {
    try {
      const response = await api.get('/duenios/clientes/listado', { params });
      return handleApiResponse<Cliente[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener clientes',
      };
    }
  },

  getEmpresaGestion: async (empresaId: string): Promise<ApiResponse<{ empresa: any; admins: any[]; autorizados: any[] }>> => {
    try {
      const response = await api.get(`/duenios/clientes/${empresaId}/empresa-gestion`);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener admins y autorizados',
      };
    }
  },

  asignarAdminEmpresa: async (
    empresaId: string,
    data: { dni: string; nombre?: string; apellido?: string; telefono?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/duenios/clientes/${empresaId}/empresa-admins`, data);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al asignar administrador',
      };
    }
  },

  quitarAdminEmpresa: async (empresaId: string, adminClienteId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.delete(`/duenios/clientes/${empresaId}/empresa-admins/${adminClienteId}`);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al quitar administrador',
      };
    }
  },

  agregarAutorizadoEmpresa: async (
    empresaId: string,
    data: { dni: string; nombre?: string; apellido?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/duenios/clientes/${empresaId}/empresa-autorizados`, data);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al autorizar DNI',
      };
    }
  },

  eliminarAutorizadoEmpresa: async (empresaId: string, autorizadoId: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.delete(`/duenios/clientes/${empresaId}/empresa-autorizados/${autorizadoId}`);
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar autorizado',
      };
    }
  },

  actualizarCuitEmpresa: async (empresaId: string, cuit: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/duenios/clientes/${empresaId}/cuit`, { cuit });
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar CUIT',
      };
    }
  },

  actualizarEmpresa: async (
    empresaId: string,
    data: {
      nombre: string;
      cuit: string;
      codigoUnico: string;
      telefono?: string;
      direccion?: string;
      observaciones?: string;
      pin?: string;
    }
  ): Promise<ApiResponse<Cliente>> => {
    try {
      const response = await api.patch(`/duenios/clientes/${empresaId}/empresa`, data);
      return handleApiResponse<Cliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar empresa',
      };
    }
  },

  toggleCuentaCorriente: async (
    id: string,
    data: {
      habilitada?: boolean;
      limite?: number;
      tipoTarifa?: 'LISTA_NORMAL' | 'PERSONALIZADA';
      tarifaValorKm?: number;
      tarifaPrecioTramo?: number;
      tarifaValorHoraEspera?: number;
      pagaChoferTipo?: 'LISTA_NORMAL' | 'PERSONALIZADO';
      choferValorKm?: number;
      choferPrecioTramo?: number;
      choferValorHoraEspera?: number;
    }
  ): Promise<ApiResponse<Cliente>> => {
    try {
      const response = await api.patch(`/duenios/clientes/${id}/cuenta-corriente`, data);
      return handleApiResponse<Cliente>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar cuenta corriente',
      };
    }
  },

  getViajesCliente: async (id: string): Promise<ApiResponse<{ cliente: Cliente; viajes: Viaje[]; pagos?: PagoCuentaCorriente[] }>> => {
    try {
      const response = await api.get(`/duenios/clientes/${id}/viajes`);
      return handleApiResponse<{ cliente: Cliente; viajes: Viaje[]; pagos?: PagoCuentaCorriente[] }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener viajes del cliente',
      };
    }
  },

  getRadiografiaCliente: async (id: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.get(`/duenios/clientes/${id}/radiografia`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener radiografía del cliente',
      };
    }
  },

  registrarPago: async (
    id: string,
    data: { monto: number; metodoPago?: string; observaciones?: string }
  ): Promise<ApiResponse<{ cliente: Cliente; pago: PagoCuentaCorriente; esPagoParcial: boolean }>> => {
    try {
      const response = await api.post(`/duenios/clientes/${id}/pago`, data);
      return handleApiResponse<{ cliente: Cliente; pago: PagoCuentaCorriente; esPagoParcial: boolean }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al registrar abono',
      };
    }
  }
};

// Viajes impagos reportados por los choferes (los resuelve el dueño)
export type ResolucionImpago = 'COBRADO_CHOFER' | 'COBRADO_AGENCIA' | 'PERDIDA';
export interface ImpagosPorChofer {
  chofer: { id: string; nombre: string; apellido: string; numeroChofer: string };
  total: number;
  ultimos30Dias: number;
  montoTotal: number;
}
export const viajeImpagoService = {
  listar: async (
    filtro: 'PENDIENTES' | 'RESUELTOS' | 'TODOS' = 'PENDIENTES'
  ): Promise<
    ApiResponse<any[]> & {
      resumen?: { pendientes: number; montoPendiente: number };
      porChofer?: ImpagosPorChofer[];
    }
  > => {
    try {
      const response = await api.get('/duenios/viajes-impagos', { params: { filtro } });
      return {
        ...handleApiResponse<any[]>(response),
        resumen: response.data?.resumen,
        porChofer: response.data?.porChofer || [],
      };
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener los viajes impagos',
      };
    }
  },

  resolver: async (
    id: string,
    data: { resolucion: ResolucionImpago; montoCobrado?: number; nota?: string }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/duenios/viajes-impagos/${id}/resolver`, data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al resolver el viaje impago',
      };
    }
  },
};

// Servicio de Notificaciones Web Push (VAPID)
export const pushService = {
  getPublicKey: async (): Promise<ApiResponse<{ publicKey: string }>> => {
    try {
      const response = await api.get('/push/public-key');
      return handleApiResponse<{ publicKey: string }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener clave pública VAPID',
      };
    }
  },

  subscribe: async (subscription: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/push/subscribe', { subscription });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al guardar suscripción push',
      };
    }
  },

  unsubscribe: async (endpoint: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/push/unsubscribe', { endpoint });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al desuscribir',
      };
    }
  },

  enviarPrueba: async (): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/push/test');
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al enviar prueba push',
      };
    }
  },

  // Token de Firebase de la APK del chofer (push nativo)
  registrarTokenFcm: async (token: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/push/fcm-token', { token, plataforma: 'android' });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al guardar el token de notificaciones',
      };
    }
  },

  eliminarTokenFcm: async (token: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/push/fcm-token/eliminar', { token });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: 'Error al eliminar el token de notificaciones' };
    }
  },
};

// Servicio de Gastos Operativos y Fijos de la Remisería (Panel del Dueño)
export const gastoRemiseriaService = {
  getAll: async (params?: {
    desde?: string;
    hasta?: string;
    periodoMes?: string;
    categoria?: string;
    estado?: string;
    metodoPago?: string;
    esRecurrente?: string;
    coordinadorId?: string;
    q?: string;
  }): Promise<ApiResponse<GastosRemiseriaResponse>> => {
    try {
      const response = await api.get('/gastos-remiseria', { params });
      return handleApiResponse<GastosRemiseriaResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener gastos de la remisería',
      };
    }
  },

  create: async (data: CreateGastoRemiseriaData): Promise<ApiResponse<GastoRemiseria>> => {
    try {
      const response = await api.post('/gastos-remiseria', data);
      return handleApiResponse<GastoRemiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al registrar gasto',
      };
    }
  },

  update: async (id: string, data: Partial<CreateGastoRemiseriaData>): Promise<ApiResponse<GastoRemiseria>> => {
    try {
      const response = await api.put(`/gastos-remiseria/${id}`, data);
      return handleApiResponse<GastoRemiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar gasto',
      };
    }
  },

  cambiarEstado: async (
    id: string,
    data?: { estado?: 'PAGADO' | 'PENDIENTE'; metodoPago?: string; numeroComprobante?: string; fecha?: string }
  ): Promise<ApiResponse<GastoRemiseria>> => {
    try {
      const response = await api.patch(`/gastos-remiseria/${id}/estado`, data || {});
      return handleApiResponse<GastoRemiseria>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al cambiar estado del gasto',
      };
    }
  },

  delete: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/gastos-remiseria/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al eliminar gasto',
      };
    }
  },

  generarRecurrentes: async (mes: string): Promise<ApiResponse<{ creados: GastoRemiseria[]; cantidad: number }>> => {
    try {
      const response = await api.post('/gastos-remiseria/generar-recurrentes', { mes });
      return handleApiResponse<{ creados: GastoRemiseria[]; cantidad: number }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al generar gastos fijos del mes',
      };
    }
  },
};

export const radarService = {
  listarChoferes: async (params?: { q?: string; remiseriaId?: string }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/radares/admin/choferes', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al cargar choferes' };
    }
  },

  listarAlertasAdmin: async (params?: {
    q?: string;
    choferId?: string;
    limite?: number;
  }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/radares/admin/alertas', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al cargar registro de alertas' };
    }
  },

  registrarAlertaChofer: async (payload: {
    radarId: string;
    radarNombre: string;
    radarRuta?: string | null;
    velocidadMaxima?: number | null;
    distanciaMetros: number;
    modoAlerta: string;
    latitudChofer: number;
    longitudChofer: number;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/radares/chofer/alerta', payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al registrar alerta' };
    }
  },

  toggleChofer: async (id: string, alertaRadaresActiva: boolean): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/radares/admin/choferes/${id}`, { alertaRadaresActiva });
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al actualizar chofer' };
    }
  },

  registrarRevisionMultas: async (
    id: string,
    payload: { estado: 'SIN_MULTAS' | 'CON_MULTAS' | null; nota?: string | null }
  ): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/radares/admin/choferes/${id}/multas`, payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al registrar revisión de multas' };
    }
  },

  listarRadares: async (params?: { q?: string; provincia?: string; origen?: string }): Promise<ApiResponse<any[]>> => {
    try {
      const response = await api.get('/radares/admin', { params });
      return handleApiResponse<any[]>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al cargar radares' };
    }
  },

  crearRadar: async (payload: {
    nombre: string;
    ruta?: string;
    provincia?: string;
    latitud: number;
    longitud: number;
    velocidadMaxima?: number | null;
    sentido?: string;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/radares/admin', payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al crear radar' };
    }
  },

  actualizarRadar: async (id: string, payload: any): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch(`/radares/admin/${id}`, payload);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al actualizar radar' };
    }
  },

  eliminarRadar: async (id: string): Promise<ApiResponse<void>> => {
    try {
      const response = await api.delete(`/radares/admin/${id}`);
      return handleApiResponse<void>(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al eliminar radar' };
    }
  },

  importarDesdeOsm: async (): Promise<
    ApiResponse<{ importados: number; actualizados: number; total: number; porProvincia: Record<string, number> }>
  > => {
    try {
      const response = await api.post('/radares/admin/importar-osm', {}, { timeout: 120000 });
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'No pudimos importar radares de OpenStreetMap',
      };
    }
  },

  importarLote: async (
    elements: any[]
  ): Promise<
    ApiResponse<{ importados: number; actualizados: number; total: number; porProvincia: Record<string, number> }>
  > => {
    try {
      const response = await api.post('/radares/admin/importar-lote', { elements }, { timeout: 60000 });
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'No pudimos guardar el lote de radares',
      };
    }
  },

  getRadaresMapa: async (): Promise<
    ApiResponse<
      Array<{
        id: string;
        nombre: string;
        ruta?: string | null;
        provincia?: string | null;
        sentido?: string | null;
        latitud: number;
        longitud: number;
        velocidadMaxima?: number | null;
      }>
    >
  > => {
    try {
      const response = await api.get('/radares/mapa');
      return handleApiResponse(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al obtener radares' };
    }
  },

  getRadaresChofer: async (): Promise<
    ApiResponse<{
      habilitado: boolean;
      radares: Array<{
        id: string;
        nombre: string;
        ruta?: string | null;
        latitud: number;
        longitud: number;
        velocidadMaxima?: number | null;
      }>;
    }>
  > => {
    try {
      const response = await api.get('/radares/chofer');
      return handleApiResponse(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al obtener radares' };
    }
  },

  getGncCercanos: async (
    lat: number,
    lon: number,
    limite = 6
  ): Promise<
    ApiResponse<
      Array<{
        osmId: string;
        nombre: string;
        marca?: string | null;
        direccion?: string | null;
        latitud: number;
        longitud: number;
        distanciaKm: number;
      }>
    >
  > => {
    try {
      const response = await api.get('/radares/gnc-cercanos', { params: { lat, lon, limite } });
      return handleApiResponse(response);
    } catch (error: any) {
      return { success: false, message: error.response?.data?.message || 'Error al buscar estaciones de GNC' };
    }
  },

  getServiciosCercanos: async (
    lat: number,
    lon: number,
    tipo: 'gnc' | 'gomeria' | 'auxilio' = 'gnc',
    limite = 6
  ): Promise<
    ApiResponse<
      Array<{
        osmId: string;
        tipo: 'gnc' | 'gomeria' | 'auxilio';
        nombre: string;
        marca?: string | null;
        direccion?: string | null;
        telefono?: string | null;
        horario?: string | null;
        latitud: number;
        longitud: number;
        distanciaKm: number;
      }>
    >
  > => {
    try {
      const response = await api.get('/radares/servicios-cercanos', {
        params: { lat, lon, tipo, limite },
      });
      return handleApiResponse(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || 'Error al buscar servicios cercanos',
      };
    }
  },
};

export default api;
