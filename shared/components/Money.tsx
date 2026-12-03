import { formatMoney } from '@core/utils/money';
import clsx from 'clsx';

export function Money({
  cents,
  size,
  className,
}: {
  cents: number;
  size?: 'sm' | 'lg' | 'xl';
  className?: string;
}) {
  return (
    <span className={clsx('money', size && `money--${size}`, className)}>{formatMoney(cents)}</span>
  );
}
