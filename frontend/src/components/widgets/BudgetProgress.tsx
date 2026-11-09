import { Show } from 'solid-js';
import { formatCurrency } from '~/state/decimal';
import './BudgetProgress.css';

interface BudgetProgressProps {
    spent: string;
    percent: number;
    currency: string;
    direction: string;
    loading?: boolean;
}

export function BudgetProgress(props: BudgetProgressProps) {
    const barWidth = () => Math.min(props.percent, 100);
    const over = () => props.percent > 100;

    return (
        <div class="budget-progress">
            <div
                class="track"
                role="progressbar"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={Math.round(barWidth())}
            >
                <Show when={!props.loading} fallback={<div class="fill loading" />}>
                    <div
                        class={`fill ${props.direction}`}
                        classList={{ over: over() }}
                        style={{ width: `${barWidth()}%` }}
                    />
                </Show>
            </div>
            <div class="label">
                <span>{formatCurrency(props.spent, props.currency)}</span>
                <span>{props.percent}%</span>
            </div>
        </div>
    );
}
