import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'keep' | 'quiet' };

const TONES = {
  primary: 'bg-accent text-accent-ink hover:brightness-110',
  keep: 'bg-keep text-keep-ink hover:brightness-110',
  quiet: 'bg-surface text-ink border border-line hover:bg-highlight',
};

export function Button({ tone = 'primary', className = '', ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-6 text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${TONES[tone]} ${className}`}
      {...rest}
    />
  );
}

export function TextField({ label, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-2 text-left">
      <span className="text-sm font-semibold text-ink">{label}</span>
      <input className="min-h-12 rounded-control border border-line bg-surface-raised px-4 text-lg text-ink" {...rest} />
      {hint ? <span className="text-sm text-ink-muted">{hint}</span> : null}
    </label>
  );
}

export function Page({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className={`mx-auto flex min-h-dvh w-full flex-col gap-8 px-5 py-10 ${wide ? 'max-w-6xl' : 'max-w-md'}`}>{children}</main>
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="font-display text-4xl leading-tight font-(--font-weight-display) text-ink">{children}</h1>
      {sub ? <p className="text-lg text-ink-muted">{sub}</p> : null}
    </header>
  );
}
