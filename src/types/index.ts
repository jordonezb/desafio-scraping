export interface DocumentoExtraido {
  nro: number;
  expediente: string;
  administrado: string;
  unidadFiscalizable: string;
  sector: string;
  resolucionApelacion: string;
  pdfUrlParams?: Record<string, string>;
  pdfFileName?: string;
  descargado: boolean;
  errorDescarga?: string;
}

export interface ConfiguracionScraper {
  delayMinMs: number;
  delayMaxMs: number;
  maxRetries: number;
  backoffFactor: number;
  maxPaginas?: number;
}
