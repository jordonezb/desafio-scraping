import { ScraperService } from './services/scraper.service';
import { Logger } from './utils/logger';
import { randomDelay } from './utils/helper';
import { DocumentoExtraido, ConfiguracionScraper } from './types';
import * as fs from 'fs';
import * as path from 'path';

// Configuración general del scraper
const CONFIG: ConfiguracionScraper = {
  delayMinMs: 1500, // Delays mínimos entre peticiones para ser educado
  delayMaxMs: 3000, // Delays máximos
  maxRetries: 4,    // Máximo número de reintentos para errores o 429
  backoffFactor: 2, // Factor multiplicador para el backoff exponencial
  maxPaginas: process.env.LIMIT_PAGES ? parseInt(process.env.LIMIT_PAGES, 10) : 3 // Límite de páginas por defecto en pruebas (para no saturar)
};

async function main() {
  Logger.info('==================================================');
  Logger.info('    INICIANDO EL DESAFÍO DE SCRAPING - OEFA       ');
  Logger.info('==================================================');
  Logger.info(`Configuración: Delays entre ${CONFIG.delayMinMs}ms y ${CONFIG.delayMaxMs}ms`);
  Logger.info(`Reintentos: ${CONFIG.maxRetries} con factor de backoff de ${CONFIG.backoffFactor}`);
  if (CONFIG.maxPaginas) {
    Logger.info(`Límite de paginación configurado a: ${CONFIG.maxPaginas} páginas`);
  } else {
    Logger.info('Paginación configurada a: Sin límite (recorrer todo)');
  }

  const scraper = new ScraperService(CONFIG);
  const todosLosDocumentos: DocumentoExtraido[] = [];
  const salidaJsonPath = path.join(process.cwd(), 'data.json');

  try {
    // 1. Inicializar la sesión (obtener Cookie y ViewState inicial)
    await scraper.initSession();
    await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);

    // 2. Procesar Página 1
    Logger.info('\n--- Procesando Página 1 ---');
    const documentosPag1 = await scraper.buscarInicial();
    Logger.success(`Página 1: Se extrajeron ${documentosPag1.length} documentos.`);
    
    // Descargar PDFs de la Página 1 inmediatamente usando el ViewState activo
    for (let i = 0; i < documentosPag1.length; i++) {
      const doc = documentosPag1[i];
      Logger.info(`[Pág 1 - Documento ${i + 1}/${documentosPag1.length}] ${doc.resolucionApelacion}`);
      await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);
      await scraper.descargarPdf(doc);
    }
    
    todosLosDocumentos.push(...documentosPag1);
    fs.writeFileSync(salidaJsonPath, JSON.stringify(todosLosDocumentos, null, 2), 'utf8');

    // 3. Paginación y extracción secuencial
    let paginaActual = 2;
    let continuarPaginando = true;

    while (continuarPaginando) {
      // Validar si alcanzamos el límite de páginas configurado
      if (CONFIG.maxPaginas && paginaActual > CONFIG.maxPaginas) {
        Logger.info(`\nSe alcanzó el límite de páginas configurado (${CONFIG.maxPaginas}). Deteniendo paginación.`);
        break;
      }

      Logger.info(`\n--- Procesando Página ${paginaActual} ---`);
      await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);
      
      const documentosPag = await scraper.paginar(paginaActual);
      
      if (documentosPag.length === 0) {
        Logger.info(`No se encontraron más registros en la página ${paginaActual}. Finalizando recorrido.`);
        continuarPaginando = false;
      } else {
        Logger.success(`Página ${paginaActual}: Se extrajeron ${documentosPag.length} documentos.`);
        
        // Descargar PDFs de la página actual inmediatamente antes de paginar de nuevo
        for (let i = 0; i < documentosPag.length; i++) {
          const doc = documentosPag[i];
          Logger.info(`[Pág ${paginaActual} - Documento ${i + 1}/${documentosPag.length}] ${doc.resolucionApelacion}`);
          await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);
          await scraper.descargarPdf(doc);
        }
        
        todosLosDocumentos.push(...documentosPag);
        fs.writeFileSync(salidaJsonPath, JSON.stringify(todosLosDocumentos, null, 2), 'utf8');
        paginaActual++;
      }
    }

    // 4. Resumen Final
    const descargadosConExito = todosLosDocumentos.filter(d => d.descargado).length;
    const fallidos = todosLosDocumentos.length - descargadosConExito;

    Logger.info(`\n==================================================`);
    Logger.info('              RESUMEN DE EJECUCIÓN                ');
    Logger.info('==================================================');
    Logger.success(`Documentos totales procesados: ${todosLosDocumentos.length}`);
    Logger.success(`PDFs descargados con éxito: ${descargadosConExito}`);
    if (fallidos > 0) {
      Logger.warn(`PDFs fallidos: ${fallidos} (Ver registros en logs/error.log y data.json)`);
    } else {
      Logger.success(`PDFs fallidos: 0`);
    }
    Logger.info(`Resultados estructurados guardados en: ${salidaJsonPath}`);
    Logger.info('==================================================\n');

  } catch (error: any) {
    Logger.error('Fallo crítico en el proceso principal del scraper:', error);
  }
}

main();
