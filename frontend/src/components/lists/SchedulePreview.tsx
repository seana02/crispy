import { For, Show } from 'solid-js';
import './SchedulePreview.css';

interface SchedulePreviewProps {
    /** YYYY-MM-DD dates, in order. */
    dates: string[];
    loading?: boolean;
    emptyMessage?: string;
}

export function SchedulePreview(props: SchedulePreviewProps) {
    return (
        <Show
            when={props.dates.length > 0}
            fallback={
                <p class="schedule-preview-empty">
                    {props.loading ? 'Loading…' : (props.emptyMessage ?? 'No occurrences.')}
                </p>
            }
        >
            <ol class="schedule-preview">
                <For each={props.dates}>{(date) => <li>{date}</li>}</For>
            </ol>
        </Show>
    );
}
