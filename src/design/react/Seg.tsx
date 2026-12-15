// Automatisch kopiert aus Designregeln/kit (Version 1.0.0) – nicht hier bearbeiten
import { useId } from 'react';
import { Icon, type IconName } from './Icon.tsx';

export interface SegOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  disabled?: boolean;
}

export interface SegProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegOption<T>[];
  onChange: (value: T) => void;
  block?: boolean;
  showLabel?: boolean;
  name?: string;
  className?: string;
}

export function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
  block = false,
  showLabel = false,
  name,
  className,
}: SegProps<T>) {
  const autoName = useId();
  const groupName = name ?? autoName;
  const segClass = ['seg', block ? 'seg-block' : '', className ?? ''].filter(Boolean).join(' ');

  return (
    <fieldset className={block ? 'fieldset-plain is-block' : 'fieldset-plain'}>
      <legend className={showLabel ? 'field-label' : 'visually-hidden'}>{label}</legend>
      <div className={segClass}>
        {options.map((option) => (
          <label key={option.value} className="seg-option">
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={option.value === value}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
            />
            <span>
              {option.icon ? <Icon name={option.icon} size={16} /> : null}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
