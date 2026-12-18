import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

/** A keyboard shortcut (section 11), ignored while the learner types in a field. */
export function useHotkey(key: string, onPress: () => void) {
  const handler = useRef(onPress)
  useEffect(() => {
    handler.current = onPress
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
      if (event.key.toLowerCase() === key.toLowerCase()) handler.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [key])
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost'
  size?: 'md' | 'lg'
}

const VARIANTS = {
  primary: 'bg-primary text-primary-ink shadow-soft hover:bg-primary-hover',
  secondary: 'bg-primary-soft text-primary-soft-ink hover:bg-line',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
}

const SIZES = {
  md: 'min-h-12 px-6 text-base',
  lg: 'min-h-16 px-10 text-xl',
}

export function Button({ variant = 'primary', size = 'md', className = '', type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
    />
  )
}

export function IconButton({
  label,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid size-12 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

type Option<T> = { value: T; label: string }

/** A row of big choice buttons (radio group). */
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  /** null: nothing chosen yet (no option is checked). */
  value: T | null
  options: Option<T>[]
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const checked = option.value === value
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(option.value)}
            className={`min-h-12 rounded-full border-2 px-5 font-semibold transition-colors ${
              checked
                ? 'border-primary bg-primary text-primary-ink'
                : 'border-line bg-surface text-ink hover:border-primary'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block font-semibold text-ink">{label}</span>
      {hint ? <span className="block text-ink-2">{hint}</span> : null}
      <span className="mt-2 block">{children}</span>
    </label>
  )
}

export const inputClass =
  'min-h-12 w-full max-w-sm rounded-2xl border-2 border-line bg-surface px-4 text-lg text-ink placeholder:text-ink-2 focus:border-primary focus:outline-none'
