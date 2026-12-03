import { formatMoney, formatMoneyCompact } from '@core/utils/money';

interface MiniBarChartProps {
  data: Array<{ label: string; value: number }>;
  tone?: 'primary' | 'accent';
  showValues?: boolean;
}

export function MiniBarChart({ data, tone = 'primary', showValues = true }: MiniBarChartProps) {
  const max = Math.max(1, ...data.map((point) => point.value));

  return (
    <div
      className="chart"
      role="img"
      aria-label={`Gráfico de ventas: ${data
        .map((point) => `${point.label} ${formatMoney(point.value)}`)
        .join(', ')}`}
    >
      <div className="chart__bars">
        {data.map((point, index) => {
          const height = point.value > 0 ? Math.max(4, (point.value / max) * 100) : 2;
          const showLabel =
            data.length <= 10 ||
            index === 0 ||
            index === data.length - 1 ||
            index % Math.ceil(data.length / 7) === 0;
          return (
            <div className="chart__bar-wrap" key={`${point.label}-${index}`}>
              {showValues && data.length <= 8 ? (
                <span className="chart__value tnum">
                  {point.value > 0 ? formatMoneyCompact(point.value) : '—'}
                </span>
              ) : null}
              <div className="chart__bar-track" title={`${point.label}: ${formatMoney(point.value)}`}>
                <div
                  className={`chart__bar ${tone === 'accent' ? 'chart__bar--accent' : ''}`}
                  style={{ height: `${height}%` }}
                />
              </div>
              <span className="chart__label">{showLabel ? point.label : '\u00a0'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
