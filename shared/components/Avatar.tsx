import clsx from 'clsx';

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export function Avatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span className={clsx('avatar', large && 'avatar--lg')} aria-hidden="true">
      {initials(name) || '?'}
    </span>
  );
}
