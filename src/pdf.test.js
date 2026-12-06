import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { imageTransform, insertImage, mergePdfs, pageIndices, parsePageRanges, readPdf, removePages, safeFileName, splitPdf } from './pdf.js';

async function fixture(count = 6) {
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= count; i++) pdf.addPage([300 + i, 500]);
  return pdf.save();
}
const pageWidths = async (bytes) => (await PDFDocument.load(bytes)).getPages().map((page) => page.getWidth());

describe('page ranges', () => {
  it('accepts ranges, individual pages, spaces and Japanese full-width input', () => {
    expect(parsePageRanges(' １ - ３、 ５ ', 6)).toEqual([{ start: 1, end: 3 }, { start: 5, end: 5 }]);
  });
  it.each(['', '0', '-1', '1x', '1-2-3', '1,xyz', '1,', '2-1', '1.5', '7', '1-7', '9007199254740993'])('rejects invalid input %j completely', (input) => {
    expect(() => parsePageRanges(input, 6)).toThrow();
  });
  it('deduplicates overlapping targets without changing requested order', () => {
    expect(pageIndices(parsePageRanges('3-5,1-3,5', 6))).toEqual([2, 3, 4, 0, 1]);
  });
});

describe('PDF operations', () => {
  it('deletes original pages 2 and 4, rather than shifting page 5', async () => {
    const bytes = await fixture();
    const result = await removePages(bytes, '2,4');
    expect(await pageWidths(result.bytes)).toEqual([301, 303, 305, 306]);
    expect(await pageWidths(bytes)).toHaveLength(6);
  });
  it('deletes overlapping ranges only once, regardless of range order', async () => {
    const result = await removePages(await fixture(), '4-5,2-4,3');
    expect(await pageWidths(result.bytes)).toEqual([301, 306]);
  });
  it('rejects deleting all pages and leaves the original readable', async () => {
    const bytes = await fixture();
    await expect(removePages(bytes, '1-6,2')).rejects.toThrow('すべて');
    expect((await readPdf(bytes)).getPageCount()).toBe(6);
  });
  it('splits each comma-separated range into a new document', async () => {
    const bytes = await fixture();
    const results = await splitPdf(bytes, '4-6,2');
    expect(await pageWidths(results[0].bytes)).toEqual([304, 305, 306]);
    expect(await pageWidths(results[1].bytes)).toEqual([302]);
    expect(results.map((item) => item.suffix)).toEqual(['4-6', '2']);
    expect((await readPdf(bytes)).getPageCount()).toBe(6);
  });
  it('merges in the requested file order without mutating the inputs', async () => {
    const a = await fixture(2);
    const b = await fixture(1);
    const result = await mergePdfs([{ bytes: b }, { bytes: a }]);
    expect(await pageWidths(result.bytes)).toEqual([301, 301, 302]);
    expect((await readPdf(a)).getPageCount()).toBe(2);
    await expect(mergePdfs([{ bytes: a }])).rejects.toThrow('2つ以上');
  });
  it('rejects invalid PDF data', async () => {
    await expect(readPdf(new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
  it('embeds the image on every page in a range, once per page', async () => {
    const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64'));
    const result = await insertImage(await fixture(4), { bytes: png, type: 'image/png' }, '1-3,2', { x: 10, y: 20, width: 30, height: 30 });
    const pdf = await PDFDocument.load(result.bytes);
    for (let i = 0; i < 3; i++) expect(pdf.getPage(i).node.normalizedEntries().XObject.entries()).toHaveLength(1);
    expect(pdf.getPage(3).node.Contents()).toBeUndefined();
  });
});

describe('image positioning', () => {
  it.each([
    [0, 60, 480], [90, 130, 70], [180, 340, 140], [270, 270, 550],
  ])('maps the visible placement through a crop box rotated %i degrees', async (angle, x, y) => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 800]);
    page.setCropBox(50, 60, 300, 500);
    page.setRotation(degrees(angle));
    const transform = imageTransform(page, { x: 10, y: 20, width: 30, height: 60 });
    expect(transform).toMatchObject({ x, y, width: 30, height: 60 });
    expect(transform.rotate.angle).toBe(angle);
  });
  it('rejects an image outside any target page', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([100, 100]);
    expect(() => imageTransform(page, { x: 90, y: 10, width: 20, height: 20 })).toThrow('はみ出し');
  });
});

describe('download names', () => {
  it('adds one extension and handles empty or invalid names', () => {
    expect(safeFileName(' 論文.PDF ')).toBe('論文.pdf');
    expect(safeFileName('')).toBe('document.pdf');
    expect(safeFileName('a/b:c')).toBe('a_b_c.pdf');
  });
});
