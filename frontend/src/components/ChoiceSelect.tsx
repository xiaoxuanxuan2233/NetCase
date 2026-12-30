import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ChoiceOption {
  value: string;
  label: string;
  description: string;
}

export interface ChoiceSelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ChoiceOption[];
  disabled?: boolean;
  id?: string;
  icon?: ReactNode;
  describedBy?: string;
}

/** Descriptions are shown only while the user is choosing an option. */
export function ChoiceSelect({ label, value, onChange, options, disabled = false, id, icon, describedBy }: ChoiceSelectProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const labelId = `${controlId}-label`;
  const valueId = `${controlId}-value`;
  const menuId = `${controlId}-menu`;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const selected = options.findIndex(option => option.value === value);
  const visible = open && !disabled && options.length > 0;

  useEffect(() => {
    if (!visible) return;
    menu.current?.focus();
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [visible]);

  useEffect(() => {
    if (visible) menu.current?.children[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [visible, activeIndex]);

  function show() {
    setActiveIndex(Math.max(0, selected));
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    trigger.current?.focus();
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const count = options.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? 0 : count - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(activeIndex);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const match = options.findIndex((option, index) => index > activeIndex
        && option.label.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()));
      const first = match >= 0 ? match : options.findIndex(option =>
        option.label.toLocaleLowerCase().startsWith(event.key.toLocaleLowerCase()));
      if (first >= 0) setActiveIndex(first);
    }
  }

  return <div className="choice-select" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <span className="choice-label" id={labelId}>{label}</span>
    <button type="button" className="choice-trigger" id={controlId} ref={trigger}
      aria-labelledby={`${labelId} ${valueId}`} aria-haspopup="listbox" aria-expanded={visible}
      aria-controls={visible ? menuId : undefined} aria-describedby={describedBy} disabled={disabled || !options.length}
      onClick={() => visible ? setOpen(false) : show()}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          show();
        }
      }}>
      {icon}<span id={valueId}>{options[selected]?.label ?? value}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    {visible && <div className="choice-menu" id={menuId} role="listbox" aria-labelledby={labelId}
      aria-activedescendant={`${controlId}-option-${activeIndex}`} tabIndex={-1} ref={menu} onKeyDown={navigate}>
      {options.map((option, index) => <button type="button" role="option" tabIndex={-1}
        className={`choice-option${index === activeIndex ? ' active' : ''}`}
        id={`${controlId}-option-${index}`} key={option.value} aria-selected={option.value === value}
        aria-labelledby={`${controlId}-option-${index}-label`} aria-describedby={`${controlId}-option-${index}-description`}
        onPointerMove={() => setActiveIndex(index)} onClick={() => choose(index)}>
        <span><strong id={`${controlId}-option-${index}-label`}>{option.label}</strong>
          <small id={`${controlId}-option-${index}-description`}>{option.description}</small></span>
        {option.value === value && <Check size={16} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}
