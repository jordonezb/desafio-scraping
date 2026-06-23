import { Logger } from './logger';

export const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms));
};

/**
 * Waits for a random duration between minMs and maxMs.
 */
export const randomDelay = async (minMs: number, maxMs: number): Promise<void> => {
  const delay = Math.floor(Math.random() * (maxMs - minMs + 1) + minMs);
  Logger.info(`Waiting for politeness delay: ${(delay / 1000).toFixed(2)}s...`);
  await sleep(delay);
};

/**
 * Executes an asynchronous operation with retry logic and exponential backoff.
 * @param fn The asynchronous operation to execute.
 * @param label The label identifying the operation in logs.
 * @param maxRetries Maximum number of retries before failing.
 * @param backoffFactor Multiplier factor for the exponential delay.
 */
export const retryWithBackoff = async <T>(
  fn: () => Promise<T>,
  label: string,
  maxRetries: number = 4,
  backoffFactor: number = 2
): Promise<T> => {
  let attempt = 1;
  let delay = 1000; // Start with 1 second delay

  while (true) {
    try {
      return await fn();
    } catch (error: any) {
      const isRateLimit = error.response && error.response.status === 429;
      const errorMsg = error.response
        ? `HTTP ${error.response.status}`
        : error.message || 'Network error / timeout';

      if (attempt > maxRetries) {
        Logger.error(`Operation "${label}" failed permanently after ${maxRetries} attempts.`);
        throw error;
      }

      if (isRateLimit) {
        Logger.warn(`[Rate Limiting 429] Detected on "${label}". Retry attempt ${attempt}/${maxRetries}.`);
      } else {
        Logger.warn(`[Error] Occurred on "${label}" (${errorMsg}). Retry attempt ${attempt}/${maxRetries}.`);
      }

      // Calculate exponential wait time with random jitter
      const jitter = Math.floor(Math.random() * 500);
      const waitTime = delay * Math.pow(backoffFactor, attempt - 1) + jitter;
      
      Logger.info(`Waiting ${(waitTime / 1000).toFixed(2)}s before the next attempt...`);
      await sleep(waitTime);
      attempt++;
    }
  }
};

/**
 * Cleans special characters from a string to use it safely as a file name.
 */
export const sanitizeFileName = (text: string): string => {
  return text
    .replace(/[\\/:*?"<>|]/g, '_') // Remove invalid Windows filename characters
    .replace(/\s+/g, '_')          // Replace spaces with underscores
    .substring(0, 100);            // Limit length
};
