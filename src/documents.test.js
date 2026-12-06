import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, closeDocument, createDocument, editDocument, redoDocument, undoDocument } from './documents.js';

const file = (name) => createDocument(name, new Uint8Array([1]), 6);
describe('document state', () => {
  it('keeps IDs stable when closing a file in the middle and selects a neighbor', () => {
    const [a, b, c] = [file('a'), file('b'), file('c')];
    const result = closeDocument([a, b, c], c.id, b.id);
    expect(result.documents.find((item) => item.id === result.activeId)).toBe(c);
    expect(result.documents.map((item) => item.id)).toEqual([a.id, c.id]);
    expect(closeDocument(result.documents, c.id, c.id).activeId).toBe(a.id);
    expect(closeDocument([a], a.id, a.id)).toEqual({ documents: [], activeId: null });
  });
  it('restores exact PDF bytes and page counts through undo and redo', () => {
    const original = file('a');
    const edited = editDocument(original, { bytes: new Uint8Array([2]), pageCount: 4 });
    const undone = undoDocument(edited);
    expect(undone.bytes).toBe(original.bytes);
    expect(undone.pageCount).toBe(6);
    expect(undone.dirty).toBe(false);
    const redone = redoDocument(undone);
    expect(redone.bytes).toBe(edited.bytes);
    expect(redone.pageCount).toBe(4);
    expect(redone.dirty).toBe(true);
  });
  it('tracks unsaved changes relative to the last download, including undo', () => {
    const edited = editDocument(file('a'), { bytes: new Uint8Array([2]), pageCount: 4 });
    const saved = { ...edited, dirty: false, savedBytes: edited.bytes };
    const undone = undoDocument(saved);
    expect(undone.dirty).toBe(true);
    expect(redoDocument(undone).dirty).toBe(false);
  });
  it('clears redo after a new edit and bounds history', () => {
    let document = file('a');
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) document = editDocument(document, { bytes: new Uint8Array([i]), pageCount: 6 });
    expect(document.history).toHaveLength(HISTORY_LIMIT);
    document = editDocument(undoDocument(document), { bytes: new Uint8Array([99]), pageCount: 5 });
    expect(document.future).toHaveLength(0);
  });
});
