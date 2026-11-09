import { batch, createEffect, createSignal, onCleanup } from 'solid-js';

export function createAutoPerPage(opts: {
  itemSelector: string;
  page: () => number;
  perPage: () => number;
  onChange: (perPage: number, page: number) => void;
}) {
  const [container, setContainer] = createSignal<HTMLElement>();

  const measure = () => {
    const el = container();
    const item = el?.querySelector<HTMLElement>(opts.itemSelector);
    if (!el || !item) return;
    const style = getComputedStyle(el);
    const rowGap = parseFloat(style.rowGap) || 0;
    const cols = style.display === 'grid' ? style.gridTemplateColumns.split(' ').length : 1;
    const rows = Math.max(1, Math.floor((el.clientHeight + rowGap) / (item.offsetHeight + rowGap)));
    const next = rows * cols;
    if (next === opts.perPage()) return;
    // keep the first visible item on screen
    const page = Math.floor(((opts.page() - 1) * opts.perPage()) / next) + 1;
    opts.onChange(next, page);
  };

  createEffect(() => {
    const el = container();
    if (!el) return;
    const ro = new ResizeObserver(measure);
    const mo = new MutationObserver(measure);
    ro.observe(el);
    mo.observe(el, { childList: true, subtree: true });
    onCleanup(() => { ro.disconnect(); mo.disconnect(); });
  });

  return { setContainer, measure };
}
