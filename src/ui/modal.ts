// A panel over the menus (Settings, Chapters, the wardrobe...): while it is open, everything behind it is out of reach for the
// keyboard and for screen readers (`inert`), and the focus is inside the panel. Call the returned function to close it.
export function openModal(panel: HTMLElement, first: HTMLElement | null): () => void {
  const before = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const behind = [...document.body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== panel && !el.inert);
  for (const el of behind) el.inert = true;
  first?.focus({ preventScroll: true });
  return () => {
    for (const el of behind) el.inert = false;
    if (panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    before?.focus({ preventScroll: true });
  };
}
