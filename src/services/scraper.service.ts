import axios from 'axios';
import * as cheerio from 'cheerio';
import * as fs from 'fs';
import * as path from 'path';
import { DocumentoExtraido, ConfiguracionScraper } from '../types';
import { Logger } from '../utils/logger';
import { randomDelay, retryWithBackoff, sanitizeFileName } from '../utils/helper';

export class ScraperService {
  private baseUrl = 'https://publico.oefa.gob.pe';
  private startUrl = `${this.baseUrl}/repdig/consulta/consultaTfa.xhtml`;
  private jsessionidCookie = '';
  private viewState = '';
  private downloadDir = path.join(process.cwd(), 'downloads');

  constructor(private config: ConfiguracionScraper) {
    // Asegurar que exista el directorio de descargas
    if (!fs.existsSync(this.downloadDir)) {
      fs.mkdirSync(this.downloadDir, { recursive: true });
    }
  }

  /**
   * Inicializa la sesión del scraper haciendo un GET inicial.
   * Extrae la cookie de sesión JSESSIONID y el javax.faces.ViewState.
   */
  async initSession(): Promise<void> {
    Logger.info('Iniciando sesión en el repositorio de la OEFA...');
    
    await retryWithBackoff(async () => {
      const response = await axios.get(this.startUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });

      // Extraer Cookie
      const cookies = response.headers['set-cookie'];
      if (cookies) {
        const match = cookies.find(c => c.startsWith('JSESSIONID='));
        if (match) {
          this.jsessionidCookie = match.split(';')[0];
          Logger.info(`Sesión establecida. JSESSIONID: ${this.jsessionidCookie}`);
        }
      }

      // Extraer ViewState
      const $ = cheerio.load(response.data);
      const extractedViewState = $('#j_id1\\:javax\\.faces\\.ViewState\\:0, [name="javax.faces.ViewState"]').first().val();
      if (extractedViewState) {
        this.viewState = extractedViewState as string;
        Logger.info(`ViewState inicial obtenido: ${this.viewState.substring(0, 30)}...`);
      } else {
        throw new Error('No se pudo encontrar el token de ViewState inicial en el HTML.');
      }
    }, 'Inicialización de Sesión', this.config.maxRetries, this.config.backoffFactor);
  }

  /**
   * Ejecuta el POST de búsqueda inicial sin filtros para traer los primeros 10 registros.
   */
  async buscarInicial(): Promise<DocumentoExtraido[]> {
    Logger.info('Ejecutando búsqueda inicial sin filtros...');
    
    return await retryWithBackoff(async () => {
      const postData = new URLSearchParams();
      postData.append('listarDetalleInfraccionRAAForm', 'listarDetalleInfraccionRAAForm');
      postData.append('listarDetalleInfraccionRAAForm:txtNroexp', '');
      postData.append('listarDetalleInfraccionRAAForm:j_idt21', '');
      postData.append('listarDetalleInfraccionRAAForm:j_idt25', '');
      postData.append('listarDetalleInfraccionRAAForm:idsector', '');
      postData.append('listarDetalleInfraccionRAAForm:j_idt34', '');
      postData.append('listarDetalleInfraccionRAAForm:btnBuscar', 'listarDetalleInfraccionRAAForm:btnBuscar');
      postData.append('javax.faces.ViewState', this.viewState);
      
      // Parámetros de petición AJAX de PrimeFaces
      postData.append('javax.faces.partial.ajax', 'true');
      postData.append('javax.faces.source', 'listarDetalleInfraccionRAAForm:btnBuscar');
      postData.append('javax.faces.partial.execute', '@all');
      postData.append('javax.faces.partial.render', 'listarDetalleInfraccionRAAForm:pgLista listarDetalleInfraccionRAAForm:txtNroexp');

      const response = await axios.post(this.startUrl, postData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Faces-Request': 'partial/ajax',
          'Cookie': this.jsessionidCookie,
          'Referer': this.startUrl,
          'Origin': this.baseUrl
        }
      });

      const xml$ = cheerio.load(response.data, { xmlMode: true });
      const updateHtml = xml$('update[id="listarDetalleInfraccionRAAForm:pgLista"]').text();
      
      // Actualizar ViewState con el nuevo valor entregado en la respuesta AJAX
      const newViewState = xml$('update[id*="ViewState"]').text();
      if (newViewState) {
        this.viewState = newViewState;
      }

      if (!updateHtml) {
        throw new Error('La respuesta AJAX de búsqueda no devolvió el nodo de actualización esperado.');
      }

      return this.extraerDocumentosDeTabla(updateHtml);
    }, 'Búsqueda Inicial', this.config.maxRetries, this.config.backoffFactor);
  }

  /**
   * Paginación AJAX para obtener los siguientes lotes de registros.
   * @param pagina Número de página a consultar (1-indexed).
   */
  async paginar(pagina: number): Promise<DocumentoExtraido[]> {
    const firstIndex = (pagina - 1) * 10;
    Logger.info(`Navegando a la página ${pagina} (registro inicial: ${firstIndex})...`);
    
    return await retryWithBackoff(async () => {
      const pageData = new URLSearchParams();
      pageData.append('listarDetalleInfraccionRAAForm', 'listarDetalleInfraccionRAAForm');
      pageData.append('listarDetalleInfraccionRAAForm:txtNroexp', '');
      pageData.append('listarDetalleInfraccionRAAForm:j_idt21', '');
      pageData.append('listarDetalleInfraccionRAAForm:j_idt25', '');
      pageData.append('listarDetalleInfraccionRAAForm:idsector', '');
      pageData.append('listarDetalleInfraccionRAAForm:j_idt34', '');
      pageData.append('listarDetalleInfraccionRAAForm:dt_scrollState', '0,0');
      
      // Parámetros AJAX específicos para Paginación de PrimeFaces
      pageData.append('javax.faces.partial.ajax', 'true');
      pageData.append('javax.faces.source', 'listarDetalleInfraccionRAAForm:dt');
      pageData.append('javax.faces.partial.execute', 'listarDetalleInfraccionRAAForm:dt');
      pageData.append('javax.faces.partial.render', 'listarDetalleInfraccionRAAForm:dt');
      pageData.append('javax.faces.behavior.event', 'page');
      pageData.append('javax.faces.partial.event', 'page');
      
      pageData.append('listarDetalleInfraccionRAAForm:dt', 'listarDetalleInfraccionRAAForm:dt');
      pageData.append('listarDetalleInfraccionRAAForm:dt_pagination', 'true');
      pageData.append('listarDetalleInfraccionRAAForm:dt_first', firstIndex.toString());
      pageData.append('listarDetalleInfraccionRAAForm:dt_rows', '10');
      pageData.append('listarDetalleInfraccionRAAForm:dt_encodeFeature', 'true');
      
      pageData.append('javax.faces.ViewState', this.viewState);

      const response = await axios.post(this.startUrl, pageData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Faces-Request': 'partial/ajax',
          'Cookie': this.jsessionidCookie,
          'Referer': this.startUrl,
          'Origin': this.baseUrl
        }
      });

      const xml$ = cheerio.load(response.data, { xmlMode: true });
      const updateHtml = xml$('update[id="listarDetalleInfraccionRAAForm:dt"]').text();
      
      // Actualizar ViewState
      const newViewState = xml$('update[id*="ViewState"]').text();
      if (newViewState) {
        this.viewState = newViewState;
      }

      if (!updateHtml) {
        throw new Error(`La respuesta AJAX de paginación a pág. ${pagina} no devolvió el nodo de actualización.`);
      }

      // Envolver el HTML en un contenedor table para que cheerio no tire a la basura los TRs huérfanos
      const wrappedHtml = `<table>${updateHtml}</table>`;
      return this.extraerDocumentosDeTabla(wrappedHtml);
    }, `Paginación a Página ${pagina}`, this.config.maxRetries, this.config.backoffFactor);
  }

  /**
   * Realiza la descarga física del PDF de un documento resolviendo la llamada Mojarra POST.
   */
  async descargarPdf(doc: DocumentoExtraido): Promise<void> {
    if (!doc.pdfUrlParams) {
      Logger.warn(`Documento "${doc.resolucionApelacion}" no contiene parámetros para descargar PDF. Saltando.`);
      return;
    }

    const descName = sanitizeFileName(`RTFA_${doc.resolucionApelacion}`);
    const filePath = path.join(this.downloadDir, `${descName}.pdf`);
    doc.pdfFileName = `${descName}.pdf`;

    Logger.info(`Iniciando descarga del PDF para la resolución: ${doc.resolucionApelacion}`);

    try {
      await retryWithBackoff(async () => {
        const downloadData = new URLSearchParams();
        downloadData.append('listarDetalleInfraccionRAAForm', 'listarDetalleInfraccionRAAForm');
        downloadData.append('listarDetalleInfraccionRAAForm:txtNroexp', '');
        downloadData.append('listarDetalleInfraccionRAAForm:j_idt21', '');
        downloadData.append('listarDetalleInfraccionRAAForm:j_idt25', '');
        downloadData.append('listarDetalleInfraccionRAAForm:idsector', '');
        downloadData.append('listarDetalleInfraccionRAAForm:j_idt34', '');
        downloadData.append('listarDetalleInfraccionRAAForm:dt_scrollState', '0,0');
        downloadData.append('javax.faces.ViewState', this.viewState);

        // Adjuntar parámetros específicos del onclick Mojarra
        for (const [key, val] of Object.entries(doc.pdfUrlParams || {})) {
          downloadData.append(key, val);
        }

        const response = await axios.post(this.startUrl, downloadData.toString(), {
          responseType: 'arraybuffer',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Cookie': this.jsessionidCookie,
            'Referer': this.startUrl,
            'Origin': this.baseUrl
          }
        });

        // Verificar el contenido
        const dataBuffer = Buffer.from(response.data);
        const headerContent = dataBuffer.toString('utf8', 0, 4);

        if (headerContent !== '%PDF') {
          // Si no empieza con %PDF, el servidor falló o devolvió un mensaje HTML (por ejemplo, sesión expirada)
          throw new Error('La respuesta del servidor no es un archivo PDF válido (cabecera %PDF ausente).');
        }

        // Guardar archivo
        fs.writeFileSync(filePath, dataBuffer);
        doc.descargado = true;
        Logger.success(`Archivo guardado: ${doc.pdfFileName} (${(dataBuffer.length / 1024).toFixed(2)} KB)`);
      }, `Descarga de PDF ${doc.resolucionApelacion}`, this.config.maxRetries, this.config.backoffFactor);
      
    } catch (error: any) {
      const errorMsg = error.message || 'Error desconocido';
      doc.descargado = false;
      doc.errorDescarga = errorMsg;
      Logger.error(`Error persistente al descargar PDF del documento "${doc.resolucionApelacion}": ${errorMsg}`);
    }
  }

  /**
   * Parsea el HTML y extrae los datos de la tabla.
   */
  private extraerDocumentosDeTabla(html: string): DocumentoExtraido[] {
    const $ = cheerio.load(html);
    const rows = $('tbody tr, tr');
    const documentos: DocumentoExtraido[] = [];

    rows.each((i, el) => {
      // Ignorar fila vacía
      if ($(el).hasClass('ui-datatable-empty-message') || $(el).find('td').length < 6) {
        return;
      }

      const cols = $(el).find('td');
      
      const nroText = $(cols[0]).text().trim();
      const expediente = $(cols[1]).text().trim();
      const administrado = $(cols[2]).text().trim();
      const unidadFiscalizable = $(cols[3]).text().trim();
      const sector = $(cols[4]).text().trim();
      const resolucionApelacion = $(cols[5]).text().trim();

      // Botón de PDF está en la columna 6
      const pdfLink = $(cols[6]).find('a, button');
      const onclickAttr = pdfLink.attr('onclick') || '';
      
      let pdfUrlParams: Record<string, string> | undefined = undefined;

      // Extraer parámetros de mojarra.jsfcljs
      // Ejemplo: mojarra.jsfcljs(document.getElementById('listarDetalleInfraccionRAAForm'),{'listarDetalleInfraccionRAAForm:dt:0:j_idt63':'listarDetalleInfraccionRAAForm:dt:0:j_idt63','param_uuid':'153a6d2a-cbed-40ef-b8ef-cd2272b19867'},'');return false
      const match = onclickAttr.match(/\{([^}]+)\}/);
      if (match) {
        try {
          const paramStr = match[0].replace(/'/g, '"');
          pdfUrlParams = JSON.parse(paramStr);
        } catch (err) {
          Logger.warn(`No se pudo parsear el onclick del PDF para nro ${nroText}: ${onclickAttr}`);
        }
      }

      documentos.push({
        nro: parseInt(nroText, 10) || 0,
        expediente,
        administrado,
        unidadFiscalizable,
        sector,
        resolucionApelacion,
        pdfUrlParams,
        descargado: false
      });
    });

    return documentos;
  }
}
