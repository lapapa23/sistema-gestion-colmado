import type { ReactNode } from 'react';
import clsx from 'clsx';

interface FormFieldProps {
  label?: string;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  full?: boolean;
  children: ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  error,
  hint,
  optional,
  full,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={clsx('field', full && 'field--full', className)}>
      {label ? (
        <label className="label" htmlFor={htmlFor}>
          {label} {optional ? <span className="label__optional">(opcional)</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <span className="error-text" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="hint">{hint}</span>
      ) : null}
    </div>
  );
}
