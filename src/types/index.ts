export interface ExtractedDocument {
  index: number;
  caseNumber: string;
  party: string;
  fiscalizedUnit: string;
  sector: string;
  resolution: string;
  pdfUrlParams?: Record<string, string>;
  pdfFileName?: string;
  downloaded: boolean;
  downloadError?: string;
}

export interface ScraperConfig {
  delayMinMs: number;
  delayMaxMs: number;
  maxRetries: number;
  backoffFactor: number;
  maxPages?: number;
}
