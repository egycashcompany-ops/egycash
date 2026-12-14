// Platform seam for PDF rendering (modules never import infrastructure directly).
export {
  PDF_ASSET_ORIGIN,
  pdfDriverEnabled,
  renderPdfFromHtml,
  type PdfAsset,
} from '../../infrastructure/pdf/chromium-pdf';
