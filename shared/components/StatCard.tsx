import type { ReactNode } from 'react';
import clsx from 'clsx';

interface StatCardProps {
  label: string;
  value: ReactNode;
  meta?: ReactNode;
  icon: ReactNode;
  tone?: 'primary' | 'accent' | 'danger' | 'info';
  delay?: number;
}

export function StatCard({ label, value, meta, icon, tone = 'primary', delay = 0 }: StatCardProps) {
  return (
    <article
      className={clsx('stat', tone !== 'primary' && `stat--${tone}`)}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
    >
      <div className="stat__top">
        <span className="stat__icon">{icon}</span>
      </div>
      <div className="stat__label">{label}</div>
      <div className="stat__value tnum">{value}</div>
      {meta ? <div className="stat__meta">{meta}</div> : null}
    </article>
  );
}
