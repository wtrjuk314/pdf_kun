export const HISTORY_LIMIT = 20;

export function createDocument(name, bytes, pageCount, dirty = false) {
  return { id: crypto.randomUUID(), name, bytes, pageCount, dirty, savedBytes: dirty ? null : bytes, selected: false, history: [], future: [] };
}

const snapshot = ({ bytes, pageCount, dirty }) => ({ bytes, pageCount, dirty });

export function editDocument(document, result) {
  return { ...document, ...result, dirty: true, history: [...document.history, snapshot(document)].slice(-HISTORY_LIMIT), future: [] };
}

export function undoDocument(document) {
  if (!document.history.length) return document;
  const previous = document.history.at(-1);
  return { ...document, ...previous, dirty: previous.bytes !== document.savedBytes, history: document.history.slice(0, -1), future: [snapshot(document), ...document.future] };
}

export function redoDocument(document) {
  if (!document.future.length) return document;
  const next = document.future[0];
  return { ...document, ...next, dirty: next.bytes !== document.savedBytes, history: [...document.history, snapshot(document)].slice(-HISTORY_LIMIT), future: document.future.slice(1) };
}

export function closeDocument(documents, activeId, closingId) {
  const index = documents.findIndex((item) => item.id === closingId);
  const remaining = documents.filter((item) => item.id !== closingId);
  return { documents: remaining, activeId: activeId === closingId ? remaining[Math.min(index, remaining.length - 1)]?.id ?? null : activeId };
}
