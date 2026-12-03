import { PrismaClient } from '@prisma/client';
import { extensionNombrePropio } from './nombrePropio';

// Campos privados que NO deben viajar por defecto en ninguna respuesta (chofer, coordinador,
// pasajero). Para leerlos hay que pedirlos explícitamente: `omit: { precioEmpresa: false }` o `select`.
// - viaje.precioEmpresa: precio pactado por el dueño con un cliente empresa (ver lib/tarifaEmpresa.ts).
const crearPrismaClient = () =>
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    omit: {
      viaje: { precioEmpresa: true },
    },
    // Nombres de personas siempre en "Nombre Propio" (ver lib/nombrePropio.ts).
  }).$extends(extensionNombrePropio);

type PrismaClientApp = ReturnType<typeof crearPrismaClient>;

declare global {
  var prisma: PrismaClientApp | undefined;
}

// Configuración de Prisma con pool de conexiones optimizado para Supabase
export const prisma: PrismaClientApp = globalThis.prisma || crearPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalThis.prisma = prisma;
}
