import { Logger } from './logger';

export const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

/**
 * Espera un tiempo aleatorio entre min y max milisegundos.
 */
export const randomDelay = async (minMs: number, maxMs: number): Promise<void> => {
  const delay = Math.floor(Math.random() * (maxMs - minMs + 1) + minMs);
  Logger.info(`Esperando delay de cortesía: ${(delay / 1000).toFixed(2)}s...`);
  await sleep(delay);
};

/**
 * Ejecuta una operación asíncrona con política de reintentos y backoff exponencial.
 * @param fn Operación asíncrona a ejecutar.
 * @param label Etiqueta para identificar la operación en los logs.
 * @param maxRetries Número máximo de reintentos.
 * @param backoffFactor Factor multiplicador para el tiempo de espera exponencial.
 */
export const retryWithBackoff = async <T>(
  fn: () => Promise<T>,
  label: string,
  maxRetries: number = 5,
  backoffFactor: number = 2
): Promise<T> => {
  let attempt = 1;
  let delay = 1000; // Empezar con 1 segundo de retraso

  while (true) {
    try {
      return await fn();
    } catch (error: any) {
      const isRateLimit = error.response && error.response.status === 429;
      const errorMsg = error.response
        ? `HTTP ${error.response.status}`
        : error.message || 'Error de red / timeout';

      if (attempt > maxRetries) {
        Logger.error(`Operación "${label}" falló permanentemente tras ${maxRetries} intentos.`);
        throw error;
      }

      if (isRateLimit) {
        Logger.warn(`[Rate Limiting 429] Detectado en "${label}". Reintento ${attempt}/${maxRetries}.`);
      } else {
        Logger.warn(`[Error] Ocurrió en "${label}" (${errorMsg}). Reintento ${attempt}/${maxRetries}.`);
      }

      // Tiempo de espera con backoff exponencial más un pequeño jitter aleatorio para no sincronizar peticiones fallidas
      const jitter = Math.floor(Math.random() * 500);
      const waitTime = delay * Math.pow(backoffFactor, attempt - 1) + jitter;
      
      Logger.info(`Esperando ${(waitTime / 1000).toFixed(2)}s antes del próximo intento...`);
      await sleep(waitTime);
      attempt++;
    }
  }
};

/**
 * Limpia caracteres especiales de una cadena para usarla de forma segura en nombres de archivos.
 */
export const sanitizeFileName = (text: string): string => {
  return text
    .replace(/[\\/:*?"<>|]/g, '_') // Caracteres inválidos en Windows
    .replace(/\s+/g, '_')          // Espacios a guiones bajos
    .substring(0, 100);            // Limitar longitud
};
