import { createSignal, createMemo, on, For, Show } from 'solid-js';
import './Pagination.css';

interface PaginationProps {
    page: number;
    perPage: number;
    total: number;
    onPageChange: (page: number) => void;
}

export function Pagination(props: PaginationProps) {

    const totalPages = createMemo(() => Math.ceil(props.total / props.perPage));

    const pages = createMemo<(number | '...')[]>(() => {
        if (totalPages() <= 7) return Array.from({ length: totalPages() }, (_, i) => i + 1);
        const cur = props.page;
        if (cur <= 4) return [1, 2, 3, 4, 5, '...', totalPages()];
        if (cur >= totalPages() - 3) return [1, '...', totalPages() - 4, totalPages() - 3, totalPages() - 2, totalPages() - 1, totalPages()];
        return [1, '...', cur - 1, cur, cur + 1, '...', totalPages()];
    });

    const go = (page: number | '...') => {
        if (page === '...' || page === props.page) return;
        props.onPageChange(page);
    };

    return (
        <div class="pagination" role="navigation" aria-label="Pagination">
            <div class="pagination-pages">
                <button class="pagination-btn" onClick={() => go(props.page - 1)} disabled={props.page <= 1} type="button" aria-label="Previous page">«</button>
                <For each={pages()}>
                    {(p) => {
                        if (p === '...') {
                            return (
                                <span class="pagination-dots">...</span>
                            );
                        }
                        return (
                            <button
                                class={`pagination-btn${p === props.page ? ' active' : ''}`}
                                aria-current={p === props.page ? 'page' : undefined}
                                onClick={() => go(p)}
                                type="button"
                            >
                                {p}
                            </button>
                        )
                    }}
                </For>
                <button class="pagination-btn" onClick={() => go(props.page + 1)} disabled={props.page >= totalPages()} type="button" aria-label="Next page">»</button>
            </div>
            <div class="pagination-info">
                Page {props.page} of {totalPages()} ({props.total} items)
            </div>
        </div>
    );
}
