// Opens the print dialog with a suggested file name (browsers use the page title for "Save as PDF").
// The title stays changed until printing is finished: some browsers read it after print() has returned.
export function printAs(name: string) {
  const prev = document.title;
  document.title = name.replace(/[\\/:*?"<>|]+/g, '-').trim();
  let done = false;
  const restore = () => {
    if (done) return;
    done = true;
    window.removeEventListener('afterprint', restore);
    document.title = prev;
  };
  window.addEventListener('afterprint', restore);
  window.print();
  setTimeout(restore, 60000); // safety net if afterprint never fires
}
