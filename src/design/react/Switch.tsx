// Automatisch kopiert aus Designregeln/kit (Version 1.0.0) – nicht hier bearbeiten
export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function Switch({ checked, onChange, label, id, disabled = false, className }: SwitchProps) {
  const classes = ['switch', className ?? ''].filter(Boolean).join(' ');
  return (
    <input
      id={id}
      type="checkbox"
      role="switch"
      className={classes}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}
