// Opens the print dialog with a suggested file name (browsers use the page title for "Save as PDF").
export function printAs(name: string) {
  const prev = document.title;
  document.title = name.replace(/[\\/:*?"<>|]+/g, '-').trim();
  const restore = () => { document.title = prev; window.removeEventListener('afterprint', restore); };
  window.addEventListener('afterprint', restore);
  window.print();
  restore();
}
