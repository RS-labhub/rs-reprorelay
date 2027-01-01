"use client";

import { useCallback, useState } from "react";
import * as Select from "@radix-ui/react-select";
import { Icon } from "./icon";

export type DropdownOption = {
  value: string;
  label: string;
  description?: string;
  detail?: string;
  disabled?: boolean;
};

export type DropdownProps = {
  id: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly DropdownOption[];
  placeholder?: string;
  notice?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  tone?: "default" | "navigation";
  size?: "default" | "compact";
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

export function Dropdown({ id, value, onValueChange, options, notice, placeholder = "Select an option", disabled, required, name, tone = "default", size = "default", ...accessibility }: DropdownProps) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const attachTrigger = useCallback((node: HTMLButtonElement | null) => {
    // A native modal dialog makes body portals inert. Keep its popup in the dialog.
    setContainer(node?.closest("dialog") ?? null);
  }, []);
  const selected = options.find((option) => option.value === value);

  return <Select.Root value={selected?.value ?? ""} onValueChange={onValueChange} disabled={disabled || !options.length} required={required} name={name}>
    <Select.Trigger ref={attachTrigger} id={id} className={`dropdown-trigger dropdown-trigger-${tone} dropdown-trigger-${size}`} title={selected?.label} {...accessibility}>
      <span className="dropdown-trigger-text"><Select.Value placeholder={placeholder} /></span>
      <Select.Icon asChild><Icon name="chevronDown" /></Select.Icon>
    </Select.Trigger>
    <Select.Portal container={container ?? undefined}>
      <Select.Content className={`dropdown-popup dropdown-popup-${tone} dropdown-popup-${size}`} position="popper" sideOffset={6} align="start" collisionPadding={16} onCloseAutoFocus={(event) => {
        if (container instanceof HTMLDialogElement && !container.open) event.preventDefault();
      }}>
        <Select.ScrollUpButton className="dropdown-scroll"><Icon name="chevronUp" /></Select.ScrollUpButton>
        <Select.Viewport className="dropdown-viewport">
          {notice && <p className="dropdown-notice">{notice}</p>}
          {options.map((option) => <Select.Item key={option.value} value={option.value} textValue={option.label} disabled={option.disabled} className="dropdown-option">
            <span className="dropdown-option-icon"><Select.ItemIndicator><Icon name="check" /></Select.ItemIndicator></span>
            <span className="dropdown-option-content">
              <span className="dropdown-option-title" title={option.label}><Select.ItemText>{option.label}</Select.ItemText></span>
              {option.description && <span className="dropdown-option-description" title={option.description}>{option.description}</span>}
              {option.detail && <code className="dropdown-option-detail">{option.detail}</code>}
            </span>
          </Select.Item>)}
        </Select.Viewport>
        <Select.ScrollDownButton className="dropdown-scroll"><Icon name="chevronDown" /></Select.ScrollDownButton>
      </Select.Content>
    </Select.Portal>
  </Select.Root>;
}
