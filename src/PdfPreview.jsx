import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import './pdf-text-layer.css';
import Icon from './Icon.jsx';

GlobalWorkerOptions.workerSrc = workerUrl;
const assets = `${import.meta.env.BASE_URL}pdfjs/`;

export default function PdfPreview({ document: file, pageNumber, onPageChange, image, onPlacementChange, onGeometry, busy, onError }) {
  const [pdf, setPdf] = useState(null);
  const [viewport, setViewport] = useState(null);
  const [zoom, setZoom] = useState('fit');
  const [containerWidth, setContainerWidth] = useState(800);
  const [rendering, setRendering] = useState(true);
  const [pageInput, setPageInput] = useState(String(pageNumber));
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchResult, setSearchResult] = useState(null);
  const [searching, setSearching] = useState(false);
  const searchGeneration = useRef(0);
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const textRef = useRef(null);
  const gesture = useRef(null);
  const onErrorRef = useRef(onError);
  const onGeometryRef = useRef(onGeometry);
  onErrorRef.current = onError;
  onGeometryRef.current = onGeometry;

  useEffect(() => { setPageInput(String(pageNumber)); }, [pageNumber]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width));
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPdf(null);
    setViewport(null);
    setRendering(true);
    searchGeneration.current += 1;
    setSearchResult(null);
    setSearching(false);
    const task = getDocument({ data: file.bytes.slice(), cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`, iccUrl: `${assets}iccs/`, isEvalSupported: false });
    task.promise.then((value) => { if (!cancelled) setPdf(value); }).catch((error) => { if (!cancelled) { setRendering(false); onErrorRef.current(error); } });
    return () => { cancelled = true; searchGeneration.current += 1; void task.destroy(); };
  }, [file.bytes]);

  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    let renderTask;
    let textLayer;
    setRendering(true);
    (async () => {
      const page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const natural = page.getViewport({ scale: 1 });
      const scale = zoom === 'fit' ? Math.max(0.15, Math.min(1.6, (containerWidth - 56) / natural.width)) : Number(zoom);
      const nextViewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(nextViewport.width * pixelRatio);
      canvas.height = Math.floor(nextViewport.height * pixelRatio);
      canvas.style.width = `${nextViewport.width}px`;
      canvas.style.height = `${nextViewport.height}px`;
      textRef.current.replaceChildren();
      setViewport(nextViewport);
      onGeometryRef.current({ width: natural.width / natural.userUnit, height: natural.height / natural.userUnit });
      renderTask = page.render({ canvasContext: canvas.getContext('2d'), viewport: nextViewport, transform: [pixelRatio, 0, 0, pixelRatio, 0, 0] });
      await renderTask.promise;
      if (cancelled) return;
      textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: textRef.current, viewport: nextViewport });
      await textLayer.render();
      if (!cancelled) setRendering(false);
    })().catch((error) => { if (!cancelled && error.name !== 'RenderingCancelledException') { setRendering(false); onErrorRef.current(error); } });
    return () => { cancelled = true; renderTask?.cancel(); textLayer?.cancel(); };
  }, [pdf, pageNumber, zoom, containerWidth]);

  const jump = (event) => {
    event.preventDefault();
    const value = Number(pageInput);
    if (Number.isInteger(value) && value >= 1 && value <= file.pageCount) onPageChange(value);
    else setPageInput(String(pageNumber));
  };

  const search = async (event) => {
    event.preventDefault();
    if (!pdf || !query.trim()) return;
    const generation = ++searchGeneration.current;
    setSearching(true);
    setSearchResult(null);
    try {
      const pages = [];
      const needle = query.trim().normalize('NFKC').toLocaleLowerCase();
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const content = await page.getTextContent();
        if (generation !== searchGeneration.current) return;
        const text = content.items.map((item) => item.str || '').join(' ').normalize('NFKC').toLocaleLowerCase();
        if (text.includes(needle)) pages.push(number);
      }
      if (generation !== searchGeneration.current) return;
      setSearchResult({ pages, index: 0 });
      if (pages.length) onPageChange(pages[0]);
    } catch (error) { if (generation === searchGeneration.current) onErrorRef.current(error); }
    finally { if (generation === searchGeneration.current) setSearching(false); }
  };

  const nextMatch = (delta) => {
    const pages = searchResult.pages;
    const index = (searchResult.index + delta + pages.length) % pages.length;
    setSearchResult({ pages, index });
    onPageChange(pages[index]);
  };

  const startGesture = (event, mode) => {
    if (busy || !viewport || !image?.placement) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { mode, clientX: event.clientX, clientY: event.clientY, placement: { ...image.placement } };
  };

  const moveGesture = (event) => {
    const start = gesture.current;
    if (!start || !viewport) return;
    const scale = viewport.scale * viewport.userUnit;
    const dx = (event.clientX - start.clientX) / scale;
    const dy = (event.clientY - start.clientY) / scale;
    const width = viewport.width / scale;
    const height = viewport.height / scale;
    const placement = start.placement;
    if (start.mode === 'resize') {
      const ratio = placement.height / placement.width;
      const newWidth = Math.max(8, Math.min(placement.width + dx, width - placement.x, (height - placement.y) / ratio));
      onPlacementChange({ ...placement, width: newWidth, height: newWidth * ratio });
    } else {
      onPlacementChange({ ...placement, x: Math.max(0, Math.min(width - placement.width, placement.x + dx)), y: Math.max(0, Math.min(height - placement.height, placement.y + dy)) });
    }
  };

  return <section className="preview" aria-label="PDFプレビュー">
    <div className="preview-toolbar">
      <div className="page-navigation">
        <button className="icon-button" aria-label="前のページ" disabled={busy || pageNumber <= 1} onClick={() => onPageChange(pageNumber - 1)}><Icon name="left" size={18} /></button>
        <form onSubmit={jump}><input aria-label="表示ページ" inputMode="numeric" value={pageInput} disabled={busy} onChange={(event) => setPageInput(event.target.value)} onBlur={jump} /><span>/ {file.pageCount}</span></form>
        <button className="icon-button" aria-label="次のページ" disabled={busy || pageNumber >= file.pageCount} onClick={() => onPageChange(pageNumber + 1)}><Icon name="right" size={18} /></button>
      </div>
      <div className="preview-options"><button className="icon-button" aria-label="PDF内を検索" aria-expanded={searchOpen} onClick={() => setSearchOpen(!searchOpen)}><Icon name="search" size={17} /></button><label className="zoom-control"><select aria-label="表示倍率" value={zoom} onChange={(event) => setZoom(event.target.value)}><option value="fit">幅に合わせる</option><option value="0.5">50%</option><option value="0.75">75%</option><option value="1">100%</option><option value="1.5">150%</option><option value="2">200%</option></select></label></div>
    </div>
    {searchOpen && <div className="search-panel"><form onSubmit={search}><input autoFocus aria-label="検索する文字" placeholder="PDF内の文字を検索" value={query} onChange={(event) => { searchGeneration.current += 1; setSearching(false); setSearchResult(null); setQuery(event.target.value); }} /><button className="button secondary" disabled={busy || searching || !pdf || !query.trim()} type="submit">検索</button></form><div className="search-results" role="status">{searching ? '検索しています…' : searchResult ? searchResult.pages.length ? `${searchResult.index + 1} / ${searchResult.pages.length}ページで一致` : '一致する文字はありません' : '文字のあるPDFを全文検索します'}{searchResult?.pages.length > 0 && <><button className="icon-button" aria-label="前の検索結果" disabled={busy} onClick={() => nextMatch(-1)}><Icon name="left" size={15} /></button><button className="icon-button" aria-label="次の検索結果" disabled={busy} onClick={() => nextMatch(1)}><Icon name="right" size={15} /></button></>}</div></div>}
    <div className="preview-scroll" ref={containerRef} aria-busy={rendering}>
      {rendering && <div className="render-status" role="status"><span className="spinner" />ページを表示しています</div>}
      <div className="page-surface" style={viewport ? { width: viewport.width, height: viewport.height, '--total-scale-factor': viewport.scale * viewport.userUnit, '--scale-round-x': '1px', '--scale-round-y': '1px' } : { width: 0, height: 0 }}>
        <canvas ref={canvasRef} aria-label={`${file.name} ${pageNumber}ページ`} />
        <div ref={textRef} className="textLayer" />
        {image?.placement && viewport && <div className="image-placement" style={{ left: image.placement.x * viewport.scale * viewport.userUnit, top: image.placement.y * viewport.scale * viewport.userUnit, width: image.placement.width * viewport.scale * viewport.userUnit, height: image.placement.height * viewport.scale * viewport.userUnit }} onPointerDown={(event) => startGesture(event, 'move')} onPointerMove={moveGesture} onPointerUp={() => { gesture.current = null; }} onPointerCancel={() => { gesture.current = null; }}>
          <img src={image.url} draggable="false" alt="挿入する画像のプレビュー" />
          <span className="placement-label">ドラッグで移動</span>
          <button className="resize-handle" aria-label="画像のサイズ変更（数値でも調整できます）" onPointerDown={(event) => { event.stopPropagation(); startGesture(event, 'resize'); }} />
        </div>}
      </div>
    </div>
    <div className="preview-footer"><span>{pageNumber} / {file.pageCount} ページ</span><span>変更後はダウンロードして保存</span></div>
  </section>;
}
