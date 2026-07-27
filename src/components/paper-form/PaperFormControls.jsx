import React from 'react'
import i18n from '@dhis2/d2-i18n'
import { cn } from '../../lib/utils'
import { resolveStageOptionDisplayLabel } from '../../lib/stageFieldLabelI18n'
import { parseMultiOptionValue, joinMultiOptionValue } from '../../lib/stageFieldRender'
import { coerceBooleanFormDisplay } from '../../lib/paperFormBoolean'
import { codeOf, valueMatchesOption } from '../ui/option-set-pill-group'

function PaperMark({ kind, checked, color }) {
    return (
        <span
            className={cn(
                'paper-mark',
                kind === 'radio' ? 'paper-mark-radio' : 'paper-mark-check',
                checked && 'paper-mark-on',
                checked && kind === 'check' && 'paper-mark-on',
                color === 'green' && 'paper-mark-green',
                color === 'red' && 'paper-mark-red'
            )}
            aria-hidden
        >
            {checked && kind === 'check' ? '✓' : null}
        </span>
    )
}

function PaperOption({ id, name, kind, checked, disabled, label, code, onSelect, 'aria-label': ariaLabel }) {
    const a11y = ariaLabel || label || undefined
    let color = undefined
    const lcLabel = String(label || '').toLowerCase().trim()
    const isYes = code === 'true' || /\byes\b/.test(lcLabel) || lcLabel.includes('បាទ') || lcLabel.includes('ចាស')
    const isNo = code === 'false' || /\bno\b/.test(lcLabel) || lcLabel.includes('ទេ')
    
    if (isYes) color = 'green'
    else if (isNo && !isYes) color = 'red'

    return (
        <label 
            className="paper-option" 
            htmlFor={id}
            onMouseDown={(e) => {
                // Prevent focus on click to avoid browser auto-scroll. 
                // Keyboard tab focus will still work and scroll normally.
                e.preventDefault()
            }}
        >
            <input
                type={kind === 'radio' ? 'radio' : 'checkbox'}
                id={id}
                name={name}
                checked={checked}
                disabled={disabled}
                aria-label={a11y}
                onChange={() => onSelect?.()}
            />
            <PaperMark kind={kind} checked={checked} color={color} />
            {label ? <span className="paper-option-label">{label}</span> : null}
        </label>
    )
}

/** Single-select: ○ options (vertical stack or horizontal row). */
export function PaperFormRadioGroup({
    name,
    value,
    options = [],
    onChange,
    disabled = false,
    layout = 'stack',
    allowEmpty = false,
}) {
    const items = allowEmpty
        ? [{ code: '', label: i18n.t('—'), isEmpty: true }, ...options]
        : options

    const layoutClass =
        layout === 'inline'
            ? 'paper-answers-inline'
            : layout === 'four-column'
              ? 'paper-answers-four-col'
              : layout === 'two-column'
                ? 'paper-answers-two-col'
                : 'paper-answers-stack'

    const body = (
        <div className={layoutClass}>
            {items.map((opt) => {
                const code = codeOf(opt)
                const id = `${name}-${code ?? 'empty'}`
                const label = opt.isEmpty ? opt.label : resolveStageOptionDisplayLabel(opt)
                const selected = opt.isEmpty
                    ? !value || String(value).trim() === ''
                    : valueMatchesOption(value, opt)
                return (
                    <PaperOption
                        key={id}
                        id={id}
                        name={name}
                        kind="radio"
                        checked={selected}
                        disabled={disabled}
                        label={label}
                        code={code}
                        onSelect={() => onChange?.(opt.isEmpty ? '' : code)}
                    />
                )
            })}
        </div>
    )
    return body
}

/** Multi-select: □ checklist (vertical or two columns). */
export function PaperFormCheckboxList({
    options = [],
    value,
    onChange,
    disabled = false,
    layout = 'stack',
}) {
    const selected = parseMultiOptionValue(value)
    const isOn = (opt) =>
        selected.some((v) => valueMatchesOption(v, opt) || String(v) === String(codeOf(opt)))

    const toggle = (opt) => {
        if (disabled) return
        const code = String(codeOf(opt))
        const next = new Set(selected.map(String))
        if (next.has(code)) next.delete(code)
        else next.add(code)
        onChange(joinMultiOptionValue([...next]))
    }

    const layoutClass =
        layout === 'inline'
            ? 'paper-answers-inline paper-answers-indented'
            : layout === 'four-column'
              ? 'paper-answers-four-col paper-answers-indented'
              : layout === 'two-column'
                ? 'paper-answers-two-col paper-answers-indented'
                : 'paper-answers-stack paper-answers-indented'

    return (
        <div className={layoutClass}>
            {options.map((opt) => {
                const code = codeOf(opt)
                const id = `paper-cb-${code}`
                const checked = isOn(opt)
                return (
                    <PaperOption
                        key={id}
                        id={id}
                        kind="check"
                        checked={checked}
                        disabled={disabled}
                        label={resolveStageOptionDisplayLabel(opt)}
                        code={code}
                        onSelect={() => toggle(opt)}
                    />
                )
            })}
        </div>
    )
}

/** Yes / No as ○ ទេ  ○ បាទ/ចាស — same order as DHIS2 Capture radio buttons. */
export function PaperFormYesNo({ name, value, onChange, disabled, mandatory }) {
    const current = coerceBooleanFormDisplay(value)
    const opts = [
        ...(!mandatory ? [{ code: '', label: i18n.t('—'), isEmpty: true }] : []),
        { code: 'false', label: i18n.t('No') },
        { code: 'true', label: i18n.t('Yes') },
    ]
    return (
        <PaperFormRadioGroup
            name={name}
            value={current}
            options={opts}
            onChange={onChange}
            disabled={disabled}
            layout="inline"
        />
    )
}

export function PaperFormTextLine({ value, onChange, disabled, type = 'text', className }) {
    return (
        <input
            type={type}
            value={value ?? ''}
            disabled={disabled}
            onChange={(e) => onChange?.(e.target.value)}
            className={cn('paper-line-field', className)}
        />
    )
}

export function PaperFormReadonly({ children }) {
    return <div className="paper-readonly">{children || '—'}</div>
}

/** Single □ line (Q5/Q7 checklist items). */
export function PaperFormBooleanCheck({ id, label, checked, disabled, onChange, 'aria-label': ariaLabel }) {
    return (
        <PaperOption
            id={id}
            kind="check"
            checked={checked}
            disabled={disabled}
            label={label}
            aria-label={ariaLabel}
            onSelect={() => onChange?.(!checked)}
        />
    )
}
