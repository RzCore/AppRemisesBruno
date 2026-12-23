import api, { getSocketUrl } from '@/lib/api';
import { ApiResponse } from '@/types';
import {
  ChoferCalcularPrecioPayload,
  ChoferCalcularPrecioResponse,
  ChoferMiEstadoResponse,
  ChoferSosPayload,
  PasajeroBloqueadoChofer,
  PedidoPropioPayload,
  ReservaPropiaItem,
  ReservaPropiaPayload,
} from '@/types/chofer';

export { getSocketUrl };

const handleApiResponse = <T>(response: any): ApiResponse<T> => {
  if (response?.data) {
    return response.data;
  }
  return {
    success: false,
    message: 'Error inesperado al comunicarse con el servidor.',
  };
};

export const choferExtraService = {
  getMiEstado: async (choferId?: string): Promise<ApiResponse<ChoferMiEstadoResponse>> => {
    try {
      const response = await api.get('/choferes/mi-estado', {
        params: choferId ? { choferId } : undefined,
      });
      return handleApiResponse<ChoferMiEstadoResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al obtener estado del chofer',
      };
    }
  },

  updateMiPerfilExtended: async (data: {
    vehiculoId?: string | null;
    fotoUrl?: string | null;
    vtoLicencia?: string | null;
    vtoSeguro?: string | null;
    vtoVtv?: string | null;
    vtoMatafuego?: string | null;
    aceptaMascotas?: boolean;
    aceptaSillaRuedas?: boolean;
    aceptaBaul?: boolean;
  }): Promise<ApiResponse<any>> => {
    try {
      const response = await api.patch('/choferes/mi-perfil', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar perfil',
      };
    }
  },

  getPasajerosBloqueados: async (): Promise<ApiResponse<PasajeroBloqueadoChofer[]>> => {
    try {
      const response = await api.get('/choferes/pasajeros-bloqueados');
      return handleApiResponse<PasajeroBloqueadoChofer[]>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cargar pasajeros bloqueados',
      };
    }
  },

  bloquearPasajero: async (data: {
    viajeOrigenId?: string;
    clienteId?: string;
    clienteTelefono?: string;
    motivo?: string;
  }): Promise<ApiResponse<PasajeroBloqueadoChofer>> => {
    try {
      const response = await api.post('/choferes/pasajeros-bloqueados', data);
      return handleApiResponse<PasajeroBloqueadoChofer>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al bloquear pasajero',
      };
    }
  },

  desbloquearPasajero: async (id: string): Promise<ApiResponse<{ removed: boolean }>> => {
    try {
      const response = await api.delete(`/choferes/pasajeros-bloqueados/${id}`);
      return handleApiResponse<{ removed: boolean }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al desbloquear pasajero',
      };
    }
  },

  enviarSos: async (data: ChoferSosPayload): Promise<ApiResponse<{ emitido: boolean; timestamp: string }>> => {
    try {
      const response = await api.post('/choferes/sos', data);
      return handleApiResponse<{ emitido: boolean; timestamp: string }>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al enviar alerta SOS',
      };
    }
  },

  calcularPrecioPedidoPropio: async (
    data: ChoferCalcularPrecioPayload
  ): Promise<ApiResponse<ChoferCalcularPrecioResponse>> => {
    try {
      const response = await api.post('/choferes/calcular-precio', data);
      return handleApiResponse<ChoferCalcularPrecioResponse>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al calcular tarifa',
      };
    }
  },

  crearPedidoPropio: async (data: PedidoPropioPayload): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post('/choferes/pedidos-propios', data);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cargar pedido propio',
      };
    }
  },

  crearReservaPropia: async (data: ReservaPropiaPayload): Promise<ApiResponse<ReservaPropiaItem>> => {
    try {
      const response = await api.post('/choferes/reservas-propias', data);
      return handleApiResponse<ReservaPropiaItem>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al crear reserva propia',
      };
    }
  },

  actualizarReservaPropia: async (
    id: string,
    data: ReservaPropiaPayload
  ): Promise<ApiResponse<ReservaPropiaItem>> => {
    try {
      const response = await api.patch(`/choferes/reservas-propias/${id}`, data);
      return handleApiResponse<ReservaPropiaItem>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al actualizar reserva propia',
      };
    }
  },

  iniciarReservaPropia: async (id: string): Promise<ApiResponse<any>> => {
    try {
      const response = await api.post(`/choferes/reservas-propias/${id}/iniciar`);
      return handleApiResponse<any>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al iniciar reserva',
      };
    }
  },

  cancelarReservaPropia: async (id: string): Promise<ApiResponse<ReservaPropiaItem>> => {
    try {
      const response = await api.patch(`/choferes/reservas-propias/${id}/cancelar`);
      return handleApiResponse<ReservaPropiaItem>(response);
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.message || error.response?.data?.error || 'Error al cancelar reserva',
      };
    }
  },
};
