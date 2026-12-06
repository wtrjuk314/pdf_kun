import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import PdfPreview from './PdfPreview.jsx';
import { readPdf, splitPdf, removePages, mergePdfs, insertImage, parsePageRanges, pageIndices, safeFileName, errorMessage } from './pdf.js';
import { createDocument, editDocument, undoDocument, redoDocument, closeDocument } from './documents.js';

const stem = (name) => name.replace(/\.pdf$/i, '');

export default function App() {
  const [documents, setDocuments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [range, setRange] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState(null);
  const [fileName, setFileName] = useState('');
  const [image, setImage] = useState(null);
  const [geometry, setGeometry] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef(null);
  const imageInput = useRef(null);
  const taskLock = useRef(false);
  const dragDepth = useRef(0);
  const active = documents.find((item) => item.id === activeId);
  const selected = documents.filter((item) => item.selected);
  let rangeError = '';
  let targets = [];
  if (active && range.trim()) {
    try { targets = pageIndices(parsePageRanges(range, active.pageCount)); }
    catch (error) { rangeError = error.message; }
  }

  useEffect(() => {
    if (!documents.some((item) => item.dirty)) return;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [documents]);
  useEffect(() => { const url = image?.url; return () => { if (url) URL.revokeObjectURL(url); }; }, [image?.url]);
  useEffect(() => {
    if (!geometry) return;
    setImage((previous) => {
      if (!previous) return previous;
      const placement = previous.placement;
      const factor = Math.min(1, geometry.width / placement.width, geometry.height / placement.height);
      const width = placement.width * factor;
      const height = placement.height * factor;
      const x = Math.max(0, Math.min(placement.x, geometry.width - width));
      const y = Math.max(0, Math.min(placement.y, geometry.height - height));
      if (width === placement.width && height === placement.height && x === placement.x && y === placement.y) return previous;
      return { ...previous, placement: { x, y, width, height } };
    });
  }, [geometry]);

  const showError = useCallback((error) => setNotice({ type: 'error', text: errorMessage(error) }), []);
  const receiveGeometry = useCallback((value) => setGeometry((previous) => previous?.width === value.width && previous?.height === value.height ? previous : value), []);

  const runTask = async (label, action) => {
    if (taskLock.current) return;
    taskLock.current = true;
    setBusy(label);
    setNotice(null);
    try { await action(); }
    catch (error) { showError(error); }
    finally { taskLock.current = false; setBusy(''); }
  };

  const activate = (id) => {
    if (busy) return;
    setActiveId(id);
    setPageNumber(1);
    setRange('');
    setImage(null);
    setGeometry(null);
  };

  const openFiles = (fileList) => runTask('PDFを開いています…', async () => {
    const files = Array.from(fileList);
    if (!files.length) return;
    const opened = [];
    const failures = [];
    for (const file of files) {
      try {
        if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('PDFファイルを選択してください。');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const pdf = await readPdf(bytes);
        opened.push(createDocument(file.name, bytes, pdf.getPageCount()));
      } catch (error) { failures.push(`${file.name}: ${errorMessage(error)}`); }
    }
    if (opened.length) {
      setDocuments((previous) => [...previous, ...opened]);
      setActiveId(opened[0].id);
      setPageNumber(1);
      setRange('');
      setGeometry(null);
      setImage(null);
    }
    setNotice({ type: failures.length ? 'error' : 'success', text: failures.length ? failures.join('\n') : `${opened.length}件のPDFを開きました。` });
  });

  const addResults = (results, names, afterId = activeId) => {
    const additions = results.map((result, index) => createDocument(names[index], result.bytes, result.pageCount, true));
    setDocuments((previous) => {
      const index = previous.findIndex((item) => item.id === afterId);
      const at = index < 0 ? previous.length : index + 1;
      return [...previous.slice(0, at), ...additions, ...previous.slice(at)];
    });
    setActiveId(additions[0].id);
    setPageNumber(1);
    setRange('');
    setImage(null);
    setGeometry(null);
  };

  const applyEdit = (result) => {
    setDocuments((previous) => previous.map((item) => item.id === activeId ? editDocument(item, result) : item));
    setPageNumber((previous) => Math.min(previous, result.pageCount));
    setImage(null);
  };

  const split = () => runTask('PDFを分割しています…', async () => {
    const results = await splitPdf(active.bytes, range);
    addResults(results, results.map((result) => `${stem(active.name)}_${result.suffix}.pdf`));
    setNotice({ type: 'success', text: `${results.length}件に分割しました。元のPDFも残っています。` });
  });

  const merge = () => runTask('PDFを結合しています…', async () => {
    const result = await mergePdfs(selected);
    addResults([result], ['結合したPDF.pdf'], selected.at(-1).id);
    setDocuments((previous) => previous.map((item) => ({ ...item, selected: false })));
    setNotice({ type: 'success', text: `${selected.length}件を結合しました。元のPDFも残っています。` });
  });

  const deletePages = () => runTask('ページを削除しています…', async () => {
    const result = await removePages(active.bytes, range);
    applyEdit(result);
    setRange('');
    setModal(null);
    setNotice({ type: 'success', text: `${targets.length}ページを削除しました。「元に戻す」で復元できます。` });
  });

  const history = (direction) => {
    const result = direction === 'undo' ? undoDocument(active) : redoDocument(active);
    setDocuments((previous) => previous.map((item) => item.id === activeId ? result : item));
    setPageNumber((previous) => Math.min(previous, result.pageCount));
    setImage(null);
    setRange('');
    setNotice(null);
  };

  const close = (id) => {
    const result = closeDocument(documents, activeId, id);
    setDocuments(result.documents);
    if (result.activeId !== activeId) activate(result.activeId);
    setModal(null);
  };

  const moveFile = (id, delta) => setDocuments((previous) => {
    const index = previous.findIndex((item) => item.id === id);
    const next = index + delta;
    if (next < 0 || next >= previous.length) return previous;
    const result = [...previous];
    [result[index], result[next]] = [result[next], result[index]];
    return result;
  });

  const download = (event) => {
    event.preventDefault();
    const name = safeFileName(fileName);
    const url = URL.createObjectURL(new Blob([active.bytes], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setDocuments((previous) => previous.map((item) => item.id === activeId ? { ...item, name, dirty: false, savedBytes: item.bytes } : item));
    setModal(null);
    setNotice({ type: 'success', text: 'ダウンロードを開始しました。保存先を確認してください。' });
  };

  const chooseImage = (file) => runTask('画像を読み込んでいます…', async () => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const png = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
    const jpeg = bytes[0] === 255 && bytes[1] === 216;
    if (!png && !jpeg) throw new Error('PNGまたはJPEGの画像を選択してください。');
    const url = URL.createObjectURL(file);
    try {
      const preview = new Image();
      preview.src = url;
      await preview.decode();
      const factor = Math.min(160 / preview.naturalWidth, geometry.width * 0.6 / preview.naturalWidth, geometry.height * 0.6 / preview.naturalHeight);
      const width = preview.naturalWidth * factor;
      const height = preview.naturalHeight * factor;
      setImage({ name: file.name, bytes, type: png ? 'image/png' : 'image/jpeg', url, placement: { x: Math.min(24, (geometry.width - width) / 2), y: Math.min(24, (geometry.height - height) / 2), width, height } });
      setRange(String(pageNumber));
    } catch (error) { URL.revokeObjectURL(url); throw error; }
  });

  const placeImage = () => runTask('画像を挿入しています…', async () => {
    const result = await insertImage(active.bytes, image, range, image.placement);
    applyEdit(result);
    setNotice({ type: 'success', text: `${targets.length}ページに画像を挿入しました。` });
  });

  const changePlacement = (key, rawValue) => {
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value < 0 || !image || !geometry) return;
    setImage((previous) => {
      const placement = { ...previous.placement };
      if (key === 'width') {
        const ratio = placement.height / placement.width;
        placement.width = Math.max(8, Math.min(value, geometry.width - placement.x, (geometry.height - placement.y) / ratio));
        placement.height = placement.width * ratio;
      } else placement[key] = Math.min(value, key === 'x' ? geometry.width - placement.width : geometry.height - placement.height);
      return { ...previous, placement };
    });
  };

  const fileDrag = (event) => Array.from(event.dataTransfer.types).includes('Files');
  const activeIndex = documents.findIndex((item) => item.id === activeId);
  return <div className="app" onDragEnter={(event) => { if (fileDrag(event)) { event.preventDefault(); dragDepth.current += 1; setDragOver(true); } }} onDragOver={(event) => { if (fileDrag(event)) event.preventDefault(); }} onDragLeave={(event) => { if (fileDrag(event)) { event.preventDefault(); dragDepth.current -= 1; if (dragDepth.current <= 0) setDragOver(false); } }} onDrop={(event) => { event.preventDefault(); dragDepth.current = 0; setDragOver(false); if (!busy) openFiles(event.dataTransfer.files); }}>
    <input ref={fileInput} type="file" accept=".pdf,application/pdf" multiple hidden aria-label="PDFファイルを選択" onChange={(event) => { const files = Array.from(event.target.files); event.target.value = ''; openFiles(files); }} />
    <input ref={imageInput} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden aria-label="画像ファイルを選択" onChange={(event) => { const file = event.target.files[0]; event.target.value = ''; chooseImage(file); }} />
    {sidebarOpen && <aside className="sidebar" aria-label="PDF操作">
      <h1>PDFくん</h1>
      <button className="button primary" disabled={!!busy} onClick={() => fileInput.current.click()}>PDFをアップロード</button>
      <button className="button primary" disabled={!active || !!busy} onClick={() => { setFileName(stem(active.name)); setModal({ type: 'save' }); }}>名前をつけて保存</button>
      <button className="button primary merge-button" disabled={!!busy || selected.length < 2} onClick={merge}>PDFを結合</button>
      <div className="range-field"><label htmlFor="page-range">ページ指定</label><input id="page-range" value={range} disabled={!active || !!busy} placeholder="例: 2-4,6-8" aria-invalid={!!rangeError} aria-describedby={rangeError ? 'range-help' : undefined} onChange={(event) => setRange(event.target.value)} /></div>
      {rangeError && <p id="range-help" className="error-text">{rangeError}</p>}
      <button className="button primary" disabled={!active || !!busy || !targets.length || !!rangeError} onClick={split}>PDFを分割</button>
      <button className="button purple" disabled={!active || !!busy || !targets.length || !!rangeError || targets.length === active.pageCount} onClick={() => setModal({ type: 'delete' })}>ページ削除</button>
      <button className="button primary" disabled={!active || !!busy || !geometry} onClick={() => imageInput.current.click()}>画像を挿入</button>
      {image && <div className="image-controls">
        <button className="button primary" disabled={!!busy || !targets.length || !!rangeError} onClick={placeImage}>確定</button>
        <button className="button secondary" disabled={!!busy} onClick={() => setImage(null)}>キャンセル</button>
        <div className="placement-fields">{[{ key: 'x', label: '左から' }, { key: 'y', label: '上から' }, { key: 'width', label: '幅' }].map(({ key, label }) => <label key={key}>{label}<input type="number" min={key === 'width' ? 8 : 0} step="1" disabled={!!busy} value={Math.round(image.placement[key] * 10) / 10} onChange={(event) => changePlacement(key, event.target.value)} /></label>)}</div>
        <p className="field-help">画像はドラッグで移動、右下でサイズ変更できます。</p>
      </div>}
      <div className="history-actions">
        <button className="icon-button" title="元に戻す" aria-label="元に戻す" disabled={!active || !!busy || !active.history.length} onClick={() => history('undo')}><Icon name="undo" /></button>
        <button className="icon-button" title="やり直す" aria-label="やり直す" disabled={!active || !!busy || !active.future.length} onClick={() => history('redo')}><Icon name="redo" /></button>
      </div>
      <button className="sidebar-toggle icon-button" aria-label="サイドバーを閉じる" onClick={() => setSidebarOpen(false)}><Icon name="left" /></button>
    </aside>}
    {!sidebarOpen && <button className="sidebar-show icon-button" aria-label="サイドバーを開く" onClick={() => setSidebarOpen(true)}><Icon name="right" /></button>}
    <main className="main-panel">
      <div className="tab-bar">
        <div className="pdf-tabs" role="tablist" aria-label="PDFファイル">
          {documents.length ? documents.map((item, index) => <div key={item.id} className={`pdf-tab ${activeId === item.id ? 'active' : ''}`}>
            <input type="checkbox" aria-label={`${item.name}を結合対象にする`} checked={item.selected} disabled={!!busy} onChange={() => setDocuments((previous) => previous.map((doc) => doc.id === item.id ? { ...doc, selected: !doc.selected } : doc))} />
            <button role="tab" aria-selected={activeId === item.id} disabled={!!busy} title={item.name} onClick={() => { if (activeId !== item.id) activate(item.id); }} onKeyDown={(event) => { if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + documents.length) % documents.length; activate(documents[next].id); } }}>{item.name}{item.dirty && <span aria-label="未保存"> *</span>}</button>
            <button className="icon-button" aria-label={`${item.name}を閉じる`} disabled={!!busy} onClick={() => item.dirty ? setModal({ type: 'close', id: item.id, name: item.name }) : close(item.id)}><Icon name="close" size={16} /></button>
          </div>) : <div className="pdf-tab active"><input type="checkbox" disabled aria-label="PDF 1を結合対象にする" /><button role="tab" aria-selected="true" disabled>PDF 1</button></div>}
        </div>
        <button className="icon-button add-tab" aria-label="PDFを追加" disabled={!!busy} onClick={() => fileInput.current.click()}><Icon name="plus" /></button>
        {active && <div className="tab-order"><button className="icon-button" aria-label="このPDFを左へ" title="このPDFを左へ（結合順序）" disabled={!!busy || activeIndex <= 0} onClick={() => moveFile(activeId, -1)}><Icon name="left" size={16} /></button><button className="icon-button" aria-label="このPDFを右へ" title="このPDFを右へ（結合順序）" disabled={!!busy || activeIndex >= documents.length - 1} onClick={() => moveFile(activeId, 1)}><Icon name="right" size={16} /></button></div>}
      </div>
      {notice && <div className={`notice ${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}><span>{notice.text}</span><button className="icon-button" aria-label="通知を閉じる" onClick={() => setNotice(null)}><Icon name="close" size={16} /></button></div>}
      {active && <PdfPreview key={active.id} document={active} pageNumber={pageNumber} onPageChange={setPageNumber} image={image} onPlacementChange={(placement) => setImage((previous) => ({ ...previous, placement }))} onGeometry={receiveGeometry} busy={!!busy} onError={showError} />}
    </main>
    {dragOver && <div className="drop-overlay">PDFをドロップ</div>}
    {busy && <div className="busy-bar" role="status"><span className="spinner" />{busy}</div>}
    {modal?.type === 'save' && <Modal title="名前をつけてPDFを保存" onClose={() => setModal(null)} footer={<><button className="button text-button" onClick={() => setModal(null)}>キャンセル</button><button type="submit" form="save-form" className="button text-button">保存</button></>}><form id="save-form" onSubmit={download}><label className="field-label" htmlFor="file-name">ファイル名</label><input id="file-name" className="text-input" autoFocus value={fileName} onChange={(event) => setFileName(event.target.value)} /></form></Modal>}
    {modal?.type === 'delete' && <Modal title={`${targets.length}ページを削除しますか？`} busy={!!busy} onClose={() => setModal(null)} footer={<><button className="button text-button" disabled={!!busy} onClick={() => setModal(null)}>キャンセル</button><button className="button text-button" disabled={!!busy} onClick={deletePages}>削除する</button></>}><p>対象: {range}</p><p>「元に戻す」で復元できます。</p></Modal>}
    {modal?.type === 'close' && <Modal title="変更を保存しましたか？" onClose={() => setModal(null)} footer={<><button className="button text-button" onClick={() => setModal(null)}>戻る</button><button className="button text-button" onClick={() => close(modal.id)}>保存せず閉じる</button></>}><p>「{modal.name}」には保存していない変更があります。</p></Modal>}
  </div>;
}
