import { ScraperService } from './services/scraper.service';
import { Logger } from './utils/logger';
import { randomDelay } from './utils/helper';
import { ExtractedDocument, ScraperConfig } from './types';
import * as fs from 'fs';
import * as path from 'path';

// General scraper configurations
const CONFIG: ScraperConfig = {
  delayMinMs: 1500, // Minimum politeness delay between requests
  delayMaxMs: 3000, // Maximum delay
  maxRetries: 4,    // Maximum retries for HTTP errors or 429
  backoffFactor: 2, // Exponential backoff multiplier factor
  maxPages: process.env.LIMIT_PAGES ? parseInt(process.env.LIMIT_PAGES, 10) : 3 // Page limit for verification tests
};

async function main() {
  Logger.info('==================================================');
  Logger.info('     STARTING THE SCRAPING CHALLENGE - OEFA       ');
  Logger.info('==================================================');
  Logger.info(`Config: Delays between ${CONFIG.delayMinMs}ms and ${CONFIG.delayMaxMs}ms`);
  Logger.info(`Retries: ${CONFIG.maxRetries} attempts with backoff factor of ${CONFIG.backoffFactor}`);
  if (CONFIG.maxPages) {
    Logger.info(`Paging limit set to: ${CONFIG.maxPages} pages`);
  } else {
    Logger.info('Paging configured to: No limit (process entire site)');
  }

  const scraper = new ScraperService(CONFIG);
  const allDocuments: ExtractedDocument[] = [];
  const outputJsonPath = path.join(process.cwd(), 'data.json');

  try {
    // 1. Establish session (fetch Cookie and initial ViewState)
    await scraper.initSession();
    await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);

    // 2. Process Page 1
    Logger.info('\n--- Processing Page 1 ---');
    const documentsPage1 = await scraper.initialSearch();
    Logger.success(`Page 1: Successfully extracted ${documentsPage1.length} documents.`);
    
    // Download PDFs for Page 1 immediately using the active ViewState
    for (let i = 0; i < documentsPage1.length; i++) {
      const doc = documentsPage1[i];
      Logger.info(`[Page 1 - Doc ${i + 1}/${documentsPage1.length}] ${doc.resolution}`);
      await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);
      await scraper.downloadPdf(doc);
    }
    
    allDocuments.push(...documentsPage1);
    fs.writeFileSync(outputJsonPath, JSON.stringify(allDocuments, null, 2), 'utf8');

    // 3. Paging and sequential extraction
    let currentPage = 2;
    let continuePaging = true;

    while (continuePaging) {
      // Check if the configured page limit has been reached
      if (CONFIG.maxPages && currentPage > CONFIG.maxPages) {
        Logger.info(`\nReached configured page limit (${CONFIG.maxPages}). Stopping pagination.`);
        break;
      }

      Logger.info(`\n--- Processing Page ${currentPage} ---`);
      await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);
      
      const documentsPage = await scraper.paginate(currentPage);
      
      if (documentsPage.length === 0) {
        Logger.info(`No more records found on page ${currentPage}. Finishing scrape.`);
        continuePaging = false;
      } else {
        Logger.success(`Page ${currentPage}: Successfully extracted ${documentsPage.length} documents.`);
        
        // Download PDFs for the current page immediately before navigating to the next page
        for (let i = 0; i < documentsPage.length; i++) {
          const doc = documentsPage[i];
          Logger.info(`[Page ${currentPage} - Doc ${i + 1}/${documentsPage.length}] ${doc.resolution}`);
          await randomDelay(CONFIG.delayMinMs, CONFIG.delayMaxMs);
          await scraper.downloadPdf(doc);
        }
        
        allDocuments.push(...documentsPage);
        fs.writeFileSync(outputJsonPath, JSON.stringify(allDocuments, null, 2), 'utf8');
        currentPage++;
      }
    }

    // 4. Execution Summary
    const successfullyDownloaded = allDocuments.filter(d => d.downloaded).length;
    const failed = allDocuments.length - successfullyDownloaded;

    Logger.info(`\n==================================================`);
    Logger.info('              EXECUTION SUMMARY                   ');
    Logger.info('==================================================');
    Logger.success(`Total documents processed: ${allDocuments.length}`);
    Logger.success(`PDFs successfully downloaded: ${successfullyDownloaded}`);
    if (failed > 0) {
      Logger.warn(`PDFs failed: ${failed} (Check logs/error.log and data.json)`);
    } else {
      Logger.success(`PDFs failed: 0`);
    }
    Logger.info(`Structured results saved to: ${outputJsonPath}`);
    Logger.info('==================================================\n');

  } catch (error: any) {
    Logger.error('Critical failure in the main scraper process:', error);
  }
}

main();
