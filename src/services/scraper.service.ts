import axios from 'axios';
import * as cheerio from 'cheerio';
import * as fs from 'fs';
import * as path from 'path';
import { ExtractedDocument, ScraperConfig } from '../types';
import { Logger } from '../utils/logger';
import { randomDelay, retryWithBackoff, sanitizeFileName } from '../utils/helper';

export class ScraperService {
  private baseUrl = 'https://publico.oefa.gob.pe';
  private startUrl = `${this.baseUrl}/repdig/consulta/consultaTfa.xhtml`;
  private jsessionidCookie = '';
  private viewState = '';
  private downloadDir = path.join(process.cwd(), 'downloads');

  constructor(private config: ScraperConfig) {
    // Ensure the download directory exists
    if (!fs.existsSync(this.downloadDir)) {
      fs.mkdirSync(this.downloadDir, { recursive: true });
    }
  }

  /**
   * Initializes the scraper session by making an initial GET request.
   * Extracts the JSESSIONID session cookie and the initial javax.faces.ViewState token.
   */
  async initSession(): Promise<void> {
    Logger.info('Initializing session on OEFA repository...');
    
    await retryWithBackoff(async () => {
      const response = await axios.get(this.startUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });

      // Extract Cookie
      const cookies = response.headers['set-cookie'];
      if (cookies) {
        const match = cookies.find(c => c.startsWith('JSESSIONID='));
        if (match) {
          this.jsessionidCookie = match.split(';')[0];
          Logger.info(`Session established. JSESSIONID: ${this.jsessionidCookie}`);
        }
      }

      // Extract ViewState
      const $ = cheerio.load(response.data);
      const extractedViewState = $('#j_id1\\:javax\\.faces\\.ViewState\\:0, [name="javax.faces.ViewState"]').first().val();
      if (extractedViewState) {
        this.viewState = extractedViewState as string;
        Logger.info(`Initial ViewState obtained: ${this.viewState.substring(0, 30)}...`);
      } else {
        throw new Error('Could not find the initial ViewState token in HTML.');
      }
    }, 'Session Initialization', this.config.maxRetries, this.config.backoffFactor);
  }

  /**
   * Performs the initial search AJAX POST request without filters to fetch the first 10 documents.
   */
  async initialSearch(): Promise<ExtractedDocument[]> {
    Logger.info('Executing initial search without filters...');
    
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
      
      // PrimeFaces AJAX request parameters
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
      
      // Update ViewState with the new value delivered in the AJAX response
      const newViewState = xml$('update[id*="ViewState"]').text();
      if (newViewState) {
        this.viewState = newViewState;
      }

      if (!updateHtml) {
        throw new Error('Search AJAX response did not return the expected update node.');
      }

      return this.extractDocumentsFromTable(updateHtml);
    }, 'Initial Search', this.config.maxRetries, this.config.backoffFactor);
  }

  /**
   * Paginates via AJAX to fetch subsequent sets of records.
   * @param page Target page number (1-indexed).
   */
  async paginate(page: number): Promise<ExtractedDocument[]> {
    const firstIndex = (page - 1) * 10;
    Logger.info(`Navigating to page ${page} (first index: ${firstIndex})...`);
    
    return await retryWithBackoff(async () => {
      const pageData = new URLSearchParams();
      pageData.append('listarDetalleInfraccionRAAForm', 'listarDetalleInfraccionRAAForm');
      pageData.append('listarDetalleInfraccionRAAForm:txtNroexp', '');
      pageData.append('listarDetalleInfraccionRAAForm:j_idt21', '');
      pageData.append('listarDetalleInfraccionRAAForm:j_idt25', '');
      pageData.append('listarDetalleInfraccionRAAForm:idsector', '');
      pageData.append('listarDetalleInfraccionRAAForm:j_idt34', '');
      pageData.append('listarDetalleInfraccionRAAForm:dt_scrollState', '0,0');
      
      // AJAX pagination parameters for PrimeFaces DataTable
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
      
      // Update ViewState
      const newViewState = xml$('update[id*="ViewState"]').text();
      if (newViewState) {
        this.viewState = newViewState;
      }

      if (!updateHtml) {
        throw new Error(`Pagination AJAX response to page ${page} did not return the update node.`);
      }

      // Wrap HTML in a table tag to prevent cheerio from discarding orphan TRs
      const wrappedHtml = `<table>${updateHtml}</table>`;
      return this.extractDocumentsFromTable(wrappedHtml);
    }, `Pagination to Page ${page}`, this.config.maxRetries, this.config.backoffFactor);
  }

  /**
   * Downloads the PDF file of a document by simulating Mojarra's POST form submit event.
   */
  async downloadPdf(doc: ExtractedDocument): Promise<void> {
    if (!doc.pdfUrlParams) {
      Logger.warn(`Document "${doc.resolution}" does not contain PDF download parameters. Skipping.`);
      return;
    }

    const descName = sanitizeFileName(`RTFA_${doc.resolution}`);
    const filePath = path.join(this.downloadDir, `${descName}.pdf`);
    doc.pdfFileName = `${descName}.pdf`;

    Logger.info(`Starting PDF download for resolution: ${doc.resolution}`);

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

        // Attach specific parameters from Mojarra's onclick handler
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

        // Validate the PDF binary header content
        const dataBuffer = Buffer.from(response.data);
        const headerContent = dataBuffer.toString('utf8', 0, 4);

        if (headerContent !== '%PDF') {
          throw new Error('Server response is not a valid PDF file (missing %PDF header).');
        }

        // Save physical file to disk
        fs.writeFileSync(filePath, dataBuffer);
        doc.downloaded = true;
        Logger.success(`File saved successfully: ${doc.pdfFileName} (${(dataBuffer.length / 1024).toFixed(2)} KB)`);
      }, `PDF Download ${doc.resolution}`, this.config.maxRetries, this.config.backoffFactor);
      
    } catch (error: any) {
      const errorMsg = error.message || 'Unknown error';
      doc.downloaded = false;
      doc.downloadError = errorMsg;
      Logger.error(`Persistent error downloading PDF for document "${doc.resolution}": ${errorMsg}`);
    }
  }

  /**
   * Parses the HTML table rows and extracts metadata from columns.
   */
  private extractDocumentsFromTable(html: string): ExtractedDocument[] {
    const $ = cheerio.load(html);
    const rows = $('tbody tr, tr');
    const documents: ExtractedDocument[] = [];

    rows.each((i, el) => {
      // Ignore empty messages or rows without enough columns
      if ($(el).hasClass('ui-datatable-empty-message') || $(el).find('td').length < 6) {
        return;
      }

      const cols = $(el).find('td');
      
      const indexText = $(cols[0]).text().trim();
      const caseNumber = $(cols[1]).text().trim();
      const party = $(cols[2]).text().trim();
      const fiscalizedUnit = $(cols[3]).text().trim();
      const sector = $(cols[4]).text().trim();
      const resolution = $(cols[5]).text().trim();

      // Download PDF button/anchor is in the 7th column (index 6)
      const pdfLink = $(cols[6]).find('a, button');
      const onclickAttr = pdfLink.attr('onclick') || '';
      
      let pdfUrlParams: Record<string, string> | undefined = undefined;

      // Extract Mojarra JSF submit parameters from onclick string
      // Format: mojarra.jsfcljs(document.getElementById('listarDetalleInfraccionRAAForm'),{'listarDetalleInfraccionRAAForm:dt:0:j_idt63':'...'},'');
      const match = onclickAttr.match(/\{([^}]+)\}/);
      if (match) {
        try {
          const paramStr = match[0].replace(/'/g, '"');
          pdfUrlParams = JSON.parse(paramStr);
        } catch (err) {
          Logger.warn(`Could not parse PDF onclick action parameters for row index ${indexText}: ${onclickAttr}`);
        }
      }

      documents.push({
        index: parseInt(indexText, 10) || 0,
        caseNumber,
        party,
        fiscalizedUnit,
        sector,
        resolution,
        pdfUrlParams,
        downloaded: false
      });
    });

    return documents;
  }
}
