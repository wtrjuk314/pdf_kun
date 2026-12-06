const paths = {
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h5',
  plus: 'M12 5v14 M5 12h14',
  close: 'm6 6 12 12 M6 18 18 6',
  download: 'M12 3v12 m-5-5 5 5 5-5 M5 16v4h14v-4',
  upload: 'M12 16V4 m-5 5 5-5 5 5 M4 16v4h16v-4',
  merge: 'M5 3v4c0 4 7 3 7 8v6 M19 3v4c0 4-7 3-7 8 m-4 2 4 4 4-4',
  split: 'M12 21v-7c0-4-7-3-7-7V3 M12 14c0-4 7-3 7-7V3 M2 6l3-3 3 3 M16 6l3-3 3 3',
  trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  image: 'M4 3h16v18H4z M4 17l5-5 4 4 3-3 4 4 M9 7h.01',
  left: 'm15 5-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  up: 'm5 15 7-7 7 7',
  down: 'm5 9 7 7 7-7',
  undo: 'M3 10h11a7 7 0 0 1 7 7 M3 10l6-6 M3 10l6 6',
  redo: 'M21 10H10a7 7 0 0 0-7 7 M21 10l-6-6 M21 10l-6 6',
  lock: 'M5 10h14v11H5z M8 10V6a4 4 0 0 1 8 0v4 M12 14v3',
  check: 'm5 12 4 4L19 6',
  zoom: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M9.5 9a2.5 2.5 0 1 1 4 2c-1 .6-1.5 1-1.5 2 M12 16h.01',
};

export default function Icon({ name, size = 20, ...props }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}><path d={paths[name] || paths.file} /></svg>;
}
