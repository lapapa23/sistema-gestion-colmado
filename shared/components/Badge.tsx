import type { ReactNode } from 'react';
import clsx from 'clsx';

type BadgeTone = 'neutral' | 'success' | 'danger' | 'warning' | 'info' | 'accent';

export function Badge({
  children,
  tone = 'neutral',
  dot,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  dot?: boolean;
}) {
  return (
    <span
      className={clsx(
        'badge',
        tone !== 'neutral' && `badge--${tone}`,
        dot && 'badge--dot',
      )}
    >
      {children}
    </span>
  );
}
