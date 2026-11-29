import { JSX, For, Show, batch, onMount, onCleanup, createSignal, createEffect, on } from 'solid-js';
import { Pagination } from './Pagination';
import './StyledList.css';
import { createAutoPerPage } from '~/state/createAutoPerPage';

interface Action<T> {
    label: string;
    onClick: (item: T, event: MouseEvent) => void;
    icon?: string;
    variant?: 'primary' | 'secondary' | 'danger';
}

interface BulkAction<T> {
    label: string;
    onClick: (items: T[], value?: string) => void | Promise<T[] | void>;
    variant?: 'primary' | 'secondary' | 'danger';
    options?: { label: string; value: string }[];
}

interface StyledListProps<T> {
    items: T[];
    renderRow: (item: T) => JSX.Element;
    searchValue?: string;
    onSearchChange?: (value: string) => void;
    searchPlaceholder?: string;
    filterControls?: JSX.Element;
    emptyMessage?: string;
    loading?: boolean;
    actions?: Action<T>[];
    pagination?: {
        page: number;
        perPage: number;
        total: number;
        totalPages: number;
        onPageChange: (page: number) => void;
        onPerPageChange?: (perPage: number) => void;
    };
    getKey?: (item: T) => string;
    bulkActions?: BulkAction<T>[];
}

export function StyledList<T>(props: StyledListProps<T>) {
    const handleSearch = (e: Event) => {
        const target = e.target as HTMLInputElement;
        props.onSearchChange?.(target.value);
    };

    const { setContainer } = createAutoPerPage({
        itemSelector: '.styled-list-row',
        page: () => props.pagination?.page ?? 1,
        perPage: () => props.pagination?.perPage ?? 10,
        onChange: (n, p) => {
            const pg = props.pagination;
            if (!pg?.onPerPageChange) return;
            batch(() => {
                pg.onPageChange(p);
                pg.onPerPageChange!(n);
            })
        },
    });

    const [selected, setSelected] = createSignal(new Map<string, T>());
    const selectable = () => !!props.getKey && !!props.bulkActions?.length;
    const key = (item: T) => props.getKey!(item);

    const toggle = (item: T) => setSelected((prev) => {
        const next = new Map(prev);
        next.has(key(item)) ? next.delete(key(item)) : next.set(key(item), item);
        return next;
    });

    const allOnPage = () => props.items.length > 0 && props.items.every(i => selected().has(key(i)));
    const someOnPage = () => props.items.some(i => selected().has(key(i)));

    const togglePage = () => setSelected((prev) => {
        const next = new Map(prev);
        const all = props.items.every(i => next.has(key(i)));
        props.items.forEach(i => (all ? next.delete(key(i)) : next.set(key(i), i)));
        return next;
    });

    const runBulk = async (action: BulkAction<T>, value?: string) => {
        const failed = await action.onClick([...selected().values()], value);
        setSelected(new Map((failed ?? []).map(i => [key(i), i])));
    }

    return (
        <div class="styled-list">
            <div class="styled-list-header">
                <Show when={props.onSearchChange}>
                    <div class="styled-list-search">
                        <input
                            type="text"
                            placeholder={props.searchPlaceholder ?? 'Search...'}
                            value={props.searchValue ?? ''}
                            onInput={handleSearch}
                        />
                    </div>
                </Show>
                <Show when={selectable()}>
                    <div class="styled-list-bulk">
                        <label>
                            <input
                                type="checkbox"
                                checked={allOnPage()}
                                ref={el => createEffect(() => (el.indeterminate = someOnPage() && !allOnPage()))}
                                onChange={togglePage}
                            />
                            Select page
                        </label>
                        <div class="styled-list-bulk-actions" classList={{ hidden: selected().size === 0 }}>
                            <span>{selected().size} selected</span>
                            <For each={props.bulkActions}>
                                {(a) => (
                                    <Show
                                        when={a.options}
                                        fallback={
                                            <button type="button" class={`btn-action btn-${a.variant ?? 'secondary'}`} onClick={() => runBulk(a)}>
                                                {a.label}
                                            </button>
                                        }
                                    >
                                        <select
                                            aria-label={a.label}
                                            onChange={e => {
                                                const value = e.currentTarget.value;
                                                e.currentTarget.value = '';
                                                if (value) runBulk(a, value);
                                            }}
                                        >
                                            <option value="">{a.label}</option>
                                            <For each={a.options}>{o => <option value={o.value}>{o.label}</option>}</For>
                                        </select>
                                    </Show>
                                )}
                            </For>
                        </div>
                    </div>
                </Show>
                <div class="spacer" />
                <Show when={props.filterControls}>
                    <div class="styled-list-filters">{props.filterControls}</div>
                </Show>
            </div>

            <div class="styled-list-items" ref={setContainer}>
                <Show
                    when={!props.loading}
                    fallback={<div class="styled-list-loading">Loading...</div>}
                >
                    <Show
                        when={props.items.length > 0}
                        fallback={<div class="styled-list-empty">{props.emptyMessage ?? 'No items found'}</div>}
                    >
                        <For each={props.items}>
                            {(item) => (
                                <div class="styled-list-row" classList={{ selected: selectable() && selected().has(key(item)) }}>
                                    <Show when={selectable()}>
                                        <input
                                            type="checkbox"
                                            checked={selected().has(key(item))}
                                            onChange={() => toggle(item)}
                                            aria-label="Select row"
                                        />
                                    </Show>
                                    <div class="styled-list-row-content">{props.renderRow(item)}</div>
                                    <Show when={props.actions && props.actions.length > 0}>
                                        <div class="styled-list-row-actions">
                                            <For each={props.actions}>
                                                {(action) => (
                                                    <button
                                                        class={`btn-action btn-${action.variant ?? 'secondary'}`}
                                                        onClick={(e) => { e.stopPropagation(); action.onClick(item, e); }}
                                                        type="button"
                                                        aria-label={action.label}
                                                    >
                                                        {action.icon ?? action.label}
                                                    </button>
                                                )}
                                            </For>
                                        </div>
                                    </Show>
                                </div>
                            )}
                        </For>
                    </Show>
                </Show>
            </div>

            <Show when={props.pagination}>
                <Pagination
                    page={props.pagination!.page}
                    perPage={props.pagination!.perPage}
                    total={props.pagination!.total}
                    onPageChange={props.pagination!.onPageChange}
                />
            </Show>
        </div>
    );
}
