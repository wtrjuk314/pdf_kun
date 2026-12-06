import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import PdfPreview from './PdfPreview.jsx';
import { readPdf, splitPdf, removePages, mergePdfs, insertImage, parsePageRanges, pageIndices, safeFileName, errorMessage } from './pdf.js';
import { createDocument, editDocument, undoDocument, redoDocument, closeDocument } from './documents.js';

const tools = [{ id: 'split', icon: 'split', label: '分割' }, { id: 'delete', icon: 'trash', label: '削除' }, { id: 'image', icon: 'image', label: '画像' }];
const stem = (name) => name.replace(/\.pdf$/i, '');
const formatSize = (bytes) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export default function App() {
  const [documents, setDocuments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [tool, setTool] = useState('split');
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
  return <div className={`app ${dragOver ? 'is-dragging' : ''}`} onDragEnter={(event) => { if (fileDrag(event)) { event.preventDefault(); dragDepth.current += 1; setDragOver(true); } }} onDragOver={(event) => { if (fileDrag(event)) event.preventDefault(); }} onDragLeave={(event) => { if (fileDrag(event)) { event.preventDefault(); dragDepth.current -= 1; if (dragDepth.current <= 0) setDragOver(false); } }} onDrop={(event) => { event.preventDefault(); dragDepth.current = 0; setDragOver(false); if (!busy) openFiles(event.dataTransfer.files); }}>
    <header className="app-header">
      <a className="brand" href={import.meta.env.BASE_URL} onClick={(event) => event.preventDefault()} aria-label="PDFくん"><span className="brand-symbol"><Icon name="file" size={24} /></span><span>PDFくん<span className="brand-caption">PDFを、すっきり。</span></span></a>
      <div className="header-actions"><span className="privacy-badge"><Icon name="lock" size={14} />ファイルは端末の中だけに</span><button className="button primary" disabled={!active || !!busy} onClick={() => { setFileName(stem(active.name)); setModal({ type: 'save' }); }}><Icon name="download" size={17} />ダウンロード</button></div>
    </header>
    <input ref={fileInput} type="file" accept=".pdf,application/pdf" multiple hidden aria-label="PDFファイルを選択" onChange={(event) => { const files = Array.from(event.target.files); event.target.value = ''; openFiles(files); }} />
    <input ref={imageInput} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden aria-label="画像ファイルを選択" onChange={(event) => { const file = event.target.files[0]; event.target.value = ''; chooseImage(file); }} />
    <div className="workspace">
      <aside className="files-panel" aria-label="ファイル一覧">
        <div className="panel-heading"><h2>ファイル</h2><span className="count">{documents.length}</span></div>
        <button className="button add-file" disabled={!!busy} onClick={() => fileInput.current.click()}><Icon name="plus" size={18} />PDFを追加</button>
        {documents.length ? <>
          <p className="file-instruction">チェックして結合。矢印で順序を変更。</p>
          <ol className="file-list">{documents.map((item, index) => <li key={item.id} className={`file-item ${activeId === item.id ? 'active' : ''}`}>
            <div className="file-row"><input className="file-checkbox" type="checkbox" aria-label={`${item.name}を結合対象にする`} checked={item.selected} disabled={!!busy} onChange={() => setDocuments((previous) => previous.map((doc) => doc.id === item.id ? { ...doc, selected: !doc.selected } : doc))} />
              <button className="file-open" disabled={!!busy} aria-current={activeId === item.id ? 'true' : undefined} onClick={() => { if (activeId !== item.id) activate(item.id); }}><span className="file-name" title={item.name}>{item.name}</span><span className="file-meta">{item.pageCount}ページ <span>·</span> {formatSize(item.bytes.length)}{item.dirty && <span className="unsaved-dot" title="未保存" aria-label="未保存" />}</span></button>
              <button className="icon-button file-close" aria-label={`${item.name}を閉じる`} disabled={!!busy} onClick={() => item.dirty ? setModal({ type: 'close', id: item.id, name: item.name }) : close(item.id)}><Icon name="close" size={14} /></button></div>
            <div className="file-order"><span>{String(index + 1).padStart(2, '0')}</span><button className="icon-button" disabled={!!busy || index === 0} aria-label={`${item.name}を上へ`} onClick={() => moveFile(item.id, -1)}><Icon name="up" size={14} /></button><button className="icon-button" disabled={!!busy || index === documents.length - 1} aria-label={`${item.name}を下へ`} onClick={() => moveFile(item.id, 1)}><Icon name="down" size={14} /></button></div>
          </li>)}</ol>
          <div className="merge-box"><div><Icon name="merge" size={18} /><strong>PDFを結合</strong><span>{selected.length}件選択</span></div><p>一覧の上から順に、ひとつのPDFに。</p><button className="button secondary" disabled={!!busy || selected.length < 2} onClick={merge}>選択したPDFを結合</button></div>
        </> : <div className="file-empty"><Icon name="file" size={28} /><p>まだファイルがありません</p><span>複数のPDFをまとめて<br />追加できます。</span></div>}
        <div className="local-note"><Icon name="lock" size={16} /><p>PDF・画像はサーバーに送信されません。ページを閉じる前に保存してください。</p></div>
      </aside>
      <main className="main-panel">
        <div className="document-heading"><div><span className="eyebrow">YOUR WORKSPACE</span><h1>{active?.name || 'PDFを、すっきり。'}</h1></div>{active && <div className="history-actions"><button className="icon-button" title="元に戻す" aria-label="元に戻す" disabled={!!busy || !active.history.length} onClick={() => history('undo')}><Icon name="undo" size={18} /></button><button className="icon-button" title="やり直す" aria-label="やり直す" disabled={!!busy || !active.future.length} onClick={() => history('redo')}><Icon name="redo" size={18} /></button></div>}</div>
        {notice && <div className={`notice ${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}><span>{notice.text}</span><button className="icon-button" aria-label="通知を閉じる" onClick={() => setNotice(null)}><Icon name="close" size={16} /></button></div>}
        {active ? <PdfPreview key={active.id} document={active} pageNumber={pageNumber} onPageChange={setPageNumber} image={image} onPlacementChange={(placement) => setImage((previous) => ({ ...previous, placement }))} onGeometry={receiveGeometry} busy={!!busy} onError={showError} /> : <div className="welcome">
          <div className="welcome-art"><div className="paper-back" /><div className="paper-front"><span>PDF</span><i /><i /><i /><span className="paper-seal"><Icon name="check" size={22} /></span></div><span className="art-dot one" /><span className="art-dot two" /></div>
          <span className="eyebrow">A LITTLE LESS PAPERWORK.</span><h2>ひらいて、整えて、できあがり。</h2><p>結合も、分割も、画像の挿入も。<br />いつものPDFを、ここでもっと使いやすく。</p>
          <button className="button primary welcome-open" disabled={!!busy} onClick={() => fileInput.current.click()}><Icon name="upload" size={18} />PDFを選んではじめる</button><span className="drop-hint">または、ここにファイルをドロップ</span>
          <div className="welcome-features"><span><Icon name="merge" size={17} />まとめる</span><span><Icon name="split" size={17} />分ける</span><span><Icon name="image" size={17} />画像を添える</span></div>
        </div>}
      </main>
      <aside className="tools-panel" aria-label="編集ツール"><div className="panel-heading"><h2>編集ツール</h2><Icon name="file" size={17} /></div>
        <div className="tool-tabs" role="group" aria-label="編集操作">{tools.map((item) => <button key={item.id} disabled={!!busy} className={tool === item.id ? 'selected' : ''} aria-pressed={tool === item.id} onClick={() => { setTool(item.id); if (item.id !== 'image') setImage(null); }}><Icon name={item.icon} size={19} />{item.label}</button>)}</div>
        <div className={`tool-content ${!active ? 'inactive' : ''}`}>
          <span className="step-label">{tool === 'split' ? 'SPLIT PDF' : tool === 'delete' ? 'REMOVE PAGES' : 'ADD IMAGE'}</span>
          <h3>{tool === 'split' ? '必要なページを取り出す' : tool === 'delete' ? 'いらないページを削除' : '画像をページに添える'}</h3>
          <p className="tool-description">{tool === 'split' ? 'カンマで区切った範囲ごとに、新しいPDFを作ります。' : tool === 'delete' ? '指定したページを削除します。変更は「元に戻す」で復元できます。' : 'PNG・JPEGを追加して、ページ上で位置とサイズを調整できます。'}</p>
          {tool === 'image' && <><button className="button secondary image-pick" disabled={!active || !!busy || !geometry} onClick={() => imageInput.current.click()}><Icon name="plus" size={17} />{image ? '画像を変更' : '画像を選択'}</button>{image && <div className="image-name"><Icon name="image" size={15} /><span>{image.name}</span><button className="icon-button" disabled={!!busy} aria-label="画像の挿入をキャンセル" onClick={() => setImage(null)}><Icon name="close" size={14} /></button></div>}</>}
          <label className="field-label" htmlFor="page-range">{tool === 'image' ? '挿入するページ' : 'ページ指定'}{active && <span>全{active.pageCount}ページ</span>}</label>
          <input id="page-range" className={`text-input ${rangeError ? 'invalid' : ''}`} value={range} disabled={!active || !!busy} placeholder="例: 1-3, 5" aria-invalid={!!rangeError} aria-describedby="range-help" onChange={(event) => setRange(event.target.value)} />
          <p id="range-help" className={`field-help ${rangeError ? 'error-text' : ''}`}>{rangeError || (targets.length ? `${targets.length}ページを指定しています` : '「1-3」で範囲、「1, 3」で個別に指定。')}</p>
          <button className="text-button" disabled={!active || !!busy} onClick={() => setRange(String(pageNumber))}>表示中のページを指定</button>
          {tool === 'split' && <><div className="example-card"><span>たとえば <b>1-3, 5</b> と指定すると</span><div><span>1〜3ページ</span><Icon name="plus" size={13} /><span>5ページ</span></div><small>2つのPDFを作成。元のPDFも残ります。</small></div><button className="button primary tool-submit" disabled={!active || !!busy || !targets.length || !!rangeError} onClick={split}><Icon name="split" size={17} />分割して新しいPDFを作成</button></>}
          {tool === 'delete' && <><button className="button danger tool-submit" disabled={!active || !!busy || !targets.length || !!rangeError || targets.length === active.pageCount} onClick={() => setModal({ type: 'delete' })}><Icon name="trash" size={17} />指定したページを削除</button>{active && targets.length === active.pageCount && <p className="field-help error-text">1ページ以上残してください。</p>}</>}
          {tool === 'image' && <>{image && <><div className="placement-fields">{[{ key: 'x', label: '左から' }, { key: 'y', label: '上から' }, { key: 'width', label: '幅' }].map(({ key, label }) => <label key={key}>{label}<input type="number" min={key === 'width' ? 8 : 0} step="1" disabled={!!busy} value={Math.round(image.placement[key] * 10) / 10} onChange={(event) => changePlacement(key, event.target.value)} /></label>)}</div><p className="field-help">単位: pt。縦横比を保って拡大・縮小します。右下のハンドルでも調整できます。</p></>}<button className="button primary tool-submit" disabled={!active || !!busy || !image || !targets.length || !!rangeError} onClick={placeImage}><Icon name="check" size={17} />画像の挿入を確定</button></>}
        </div>
        <div className="tip-card"><Icon name="help" size={18} /><div><strong>小さなヒント</strong><p>編集したPDFには ● が付きます。ダウンロードして、大切な変更を保存しましょう。</p></div></div>
      </aside>
    </div>
    {dragOver && <div className="drop-overlay"><Icon name="upload" size={40} /><h2>PDFをここにドロップ</h2><p>複数のファイルをまとめて開けます</p></div>}
    {busy && <div className="busy-bar" role="status" aria-live="polite"><span className="spinner" />{busy}</div>}
    {modal?.type === 'save' && <Modal title="PDFをダウンロード" onClose={() => setModal(null)} footer={<><button className="button secondary" onClick={() => setModal(null)}>キャンセル</button><button type="submit" form="save-form" className="button primary"><Icon name="download" size={16} />ダウンロード</button></>}><form id="save-form" onSubmit={download}><label className="field-label" htmlFor="file-name">ファイル名</label><div className="filename-field"><input id="file-name" className="text-input" autoFocus value={fileName} onChange={(event) => setFileName(event.target.value)} /><span>.pdf</span></div><p className="field-help">{active.pageCount}ページ · {formatSize(active.bytes.length)}</p></form></Modal>}
    {modal?.type === 'delete' && <Modal title={`${targets.length}ページを削除しますか？`} busy={!!busy} onClose={() => setModal(null)} footer={<><button className="button secondary" disabled={!!busy} onClick={() => setModal(null)}>キャンセル</button><button className="button danger" disabled={!!busy} onClick={deletePages}>削除する</button></>}><p>対象: {range}</p><p className="muted">削除後も「元に戻す」で復元できます。</p></Modal>}
    {modal?.type === 'close' && <Modal title="変更を保存しましたか？" onClose={() => setModal(null)} footer={<><button className="button secondary" onClick={() => setModal(null)}>戻る</button><button className="button danger" onClick={() => close(modal.id)}>保存せず閉じる</button></>}><p>「{modal.name}」にはダウンロードしていない変更があります。</p></Modal>}
  </div>;
}
