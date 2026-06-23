import * as fs from 'fs';
import * as path from 'path';

export class Logger {
  private static logDir = path.join(process.cwd(), 'logs');
  private static errorLogFile = path.join(Logger.logDir, 'error.log');

  private static init() {
    if (!fs.existsSync(Logger.logDir)) {
      fs.mkdirSync(Logger.logDir, { recursive: true });
    }
  }

  private static formatTime(): string {
    return new Date().toISOString();
  }

  static info(message: string) {
    const formatted = `[${Logger.formatTime()}] [INFO] ${message}`;
    console.log(`\x1b[36m${formatted}\x1b[0m`); // Cian
  }

  static success(message: string) {
    const formatted = `[${Logger.formatTime()}] [SUCCESS] ${message}`;
    console.log(`\x1b[32m${formatted}\x1b[0m`); // Verde
  }

  static warn(message: string) {
    const formatted = `[${Logger.formatTime()}] [WARN] ${message}`;
    console.log(`\x1b[33m${formatted}\x1b[0m`); // Amarillo
  }

  static error(message: string, error?: any) {
    Logger.init();
    const errorDetails = error ? ` - Details: ${error.stack || error.message || JSON.stringify(error)}` : '';
    const formatted = `[${Logger.formatTime()}] [ERROR] ${message}${errorDetails}`;
    console.error(`\x1b[31m${formatted}\x1b[0m`); // Rojo

    // Escribir en archivo de log
    try {
      fs.appendFileSync(Logger.errorLogFile, formatted + '\n', 'utf8');
    } catch (e) {
      console.error('No se pudo escribir en el archivo de log de errores:', e);
    }
  }
}
