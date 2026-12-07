// Colas espía (ADR 0010): opcionales, apagadas por defecto y solo mientras Pulse está abierto.
// Pulse crea una cola por tópico SNS y por bus de EventBridge para ver todo lo que se publica,
// y la borra al apagarlas, al cambiar de conexión y al salir.
import { z } from 'zod';

/** Lo que pide la ventana: encenderlas o apagarlas. */
export const SpyRequest = z.object({ enabled: z.boolean() });
export type SpyRequest = z.infer<typeof SpyRequest>;

/** El estado de las espías en el LocalStack de la conexión activa. */
export const SpyStatus = z.object({
  enabled: z.boolean(),
  /** Tópicos y buses que se están espiando ahora. */
  spied: z.number().int().min(0),
  /** Lo último que falló al crearlas o borrarlas, para explicarlo en la interfaz. */
  error: z.string().optional(),
});
export type SpyStatus = z.infer<typeof SpyStatus>;
