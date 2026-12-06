import { PDFDocument, degrees } from 'pdf-lib';

export function parsePageRanges(input, pageCount) {
  const normalized = input.normalize('NFKC').replace(/、/g, ',').trim();
  if (!normalized) throw new Error('ページを指定してください。例: 1-3, 5');
  return normalized.split(',').map((part) => {
    const match = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw new Error('ページ指定は「1-3, 5」の形式で入力してください。');
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > pageCount) {
      throw new Error(`1〜${pageCount}ページの範囲で、小さい番号から指定してください。`);
    }
    return { start, end };
  });
}

export function pageIndices(ranges) {
  return [...new Set(ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, index) => start - 1 + index)))];
}

export async function readPdf(bytes) {
  const pdf = await PDFDocument.load(bytes);
  if (!pdf.getPageCount()) throw new Error('ページのないPDFは開けません。');
  return pdf;
}

export async function splitPdf(bytes, rangeText) {
  const source = await readPdf(bytes);
  const ranges = parsePageRanges(rangeText, source.getPageCount());
  return Promise.all(ranges.map(async ({ start, end }) => {
    const result = await PDFDocument.create();
    const pages = await result.copyPages(source, pageIndices([{ start, end }]));
    pages.forEach((page) => result.addPage(page));
    return { bytes: await result.save(), pageCount: pages.length, suffix: start === end ? `${start}` : `${start}-${end}` };
  }));
}

export async function removePages(bytes, rangeText) {
  const pdf = await readPdf(bytes);
  const indices = pageIndices(parsePageRanges(rangeText, pdf.getPageCount()));
  if (indices.length === pdf.getPageCount()) throw new Error('すべてのページは削除できません。1ページ以上残してください。');
  indices.sort((a, b) => b - a).forEach((index) => pdf.removePage(index));
  return { bytes: await pdf.save(), pageCount: pdf.getPageCount() };
}

export async function mergePdfs(documents) {
  if (documents.length < 2) throw new Error('結合するPDFを2つ以上選択してください。');
  const result = await PDFDocument.create();
  for (const { bytes } of documents) {
    const source = await readPdf(bytes);
    const pages = await result.copyPages(source, source.getPageIndices());
    pages.forEach((page) => result.addPage(page));
  }
  return { bytes: await result.save(), pageCount: result.getPageCount() };
}

// Placement uses the visible page's top-left in PDF points, including rotation.
export function imageTransform(page, placement) {
  const { x, y, width, height } = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const visualWidth = rotation % 180 ? height : width;
  const visualHeight = rotation % 180 ? width : height;
  const { x: left, y: top, width: imageWidth, height: imageHeight } = placement;
  if (![left, top, imageWidth, imageHeight].every(Number.isFinite) || left < 0 || top < 0 || imageWidth <= 0 || imageHeight <= 0 || left + imageWidth > visualWidth + 0.01 || top + imageHeight > visualHeight + 0.01) {
    throw new Error('画像がページからはみ出しています。位置またはサイズを調整してください。');
  }
  const bottom = top + imageHeight;
  const origins = {
    0: [x + left, y + height - bottom],
    90: [x + bottom, y + left],
    180: [x + width - left, y + bottom],
    270: [x + width - bottom, y + height - left],
  };
  const origin = origins[rotation];
  if (!origin) throw new Error('このページの回転角度には対応していません。');
  return { x: origin[0], y: origin[1], width: imageWidth, height: imageHeight, rotate: degrees(rotation) };
}

export async function insertImage(bytes, image, rangeText, placement) {
  const pdf = await readPdf(bytes);
  const indices = pageIndices(parsePageRanges(rangeText, pdf.getPageCount()));
  const embedded = image.type === 'image/png' ? await pdf.embedPng(image.bytes) : await pdf.embedJpg(image.bytes);
  const targets = indices.map((index) => ({ page: pdf.getPage(index), transform: imageTransform(pdf.getPage(index), placement) }));
  targets.forEach(({ page, transform }) => page.drawImage(embedded, transform));
  return { bytes: await pdf.save(), pageCount: pdf.getPageCount() };
}

export function safeFileName(input) {
  const stem = input.trim().replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  return `${stem || 'document'}.pdf`;
}

export function errorMessage(error) {
  const message = String(error?.message || error);
  if (/encrypt|password/i.test(message)) return 'パスワード付きPDFには対応していません。保護を解除したPDFを開いてください。';
  if (/Failed to parse|No PDF header|Invalid PDF|Invalid object/i.test(message)) return 'PDFを読み込めませんでした。ファイルが破損していないか確認してください。';
  return message;
}
