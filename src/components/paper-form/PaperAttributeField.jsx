import React from 'react'
import i18n from '@dhis2/d2-i18n'
import { attributeOptionSetUiVariant } from '../../lib/stageFieldRender'
import { resolvePaperRadioLayout } from '../../lib/paperFormLayout'
import { getInputTypeForValueType } from '../../lib/fieldValidation'
import { attributeIsDatePickerDob, completedYearsFromDobIso } from '../../lib/ageDobFromAge'
import { resolveStageOptionDisplayLabel } from '../../lib/stageFieldLabelI18n'
import {
    coerceBooleanFormDisplay,
    normalizeBooleanFieldValue,
} from '../../lib/paperFormBoolean'
import { DatePicker } from '../ui/date-picker'
import { AgeBirthDateComposite } from '../ui/age-birth-date-composite'
import {
    PaperFormCheckboxList,
    PaperFormRadioGroup,
    PaperFormReadonly,
    PaperFormTextLine,
    PaperFormYesNo,
    PaperFormBooleanCheck,
} from './PaperFormControls'
import { formatProfileAttributeDisplayValue } from '../../lib/profileAttributeForm'
import { parseMultiOptionValue } from '../../lib/stageFieldRender'
import { codeOf, valueMatchesOption } from '../ui/option-set-pill-group'
import { KhmerVirtualKeyboard } from '../ui/khmer-virtual-keyboard'

export function PaperAttributeField({
    attr,
    value,
    onChange,
    disabled = false,
    readOnly = false,
    mandatory = false,
    hiddenOptionIds,
    hiddenOptionCodes,
    ageDobPair = null,
    isNameField = false,
}) {
    const showReadOnly = readOnly || disabled
    const opts = (attr?.optionSet?.options || []).filter(
        (o) => !hiddenOptionIds?.has?.(o.id) && !hiddenOptionCodes?.has?.(o.code)
    )

    if (ageDobPair && !showReadOnly) {
        return (
            <AgeBirthDateComposite
                ageValue={ageDobPair.ageValue ?? ''}
                dobIso={ageDobPair.dobValue ?? ''}
                disabled={disabled}
                onAgeChange={ageDobPair.onAgeChange}
                onDobChange={ageDobPair.onDobChange}
            />
        )
    }

    if (showReadOnly) {
        if (ageDobPair) {
            let actualAgeValue = ageDobPair.ageValue
            if ((actualAgeValue == null || actualAgeValue === '') && ageDobPair.dobValue) {
                actualAgeValue = completedYearsFromDobIso(ageDobPair.dobValue)
            }
            const ageText = formatProfileAttributeDisplayValue(
                { valueType: 'INTEGER' },
                actualAgeValue
            )
            const dobText = formatProfileAttributeDisplayValue(
                { valueType: 'DATE' },
                ageDobPair.dobValue
            )
            return (
                <div className="flex flex-wrap gap-x-6 gap-y-1">
                    <PaperFormReadonly>
                        {i18n.t('Age')}: {ageText}
                    </PaperFormReadonly>
                    <PaperFormReadonly>
                        {i18n.t('Date of birth')}: {dobText}
                    </PaperFormReadonly>
                </div>
            )
        }
        const text = formatProfileAttributeDisplayValue(attr, value)
        const variant = attributeOptionSetUiVariant(attr)
        const isMulti = variant === 'VERTICAL_MULTI' || variant === 'HORIZONTAL_MULTI'
        if (isMulti && opts.length) {
            const labels = parseMultiOptionValue(value)
                .map((code) => {
                    const hit = opts.find((o) => valueMatchesOption(code, o))
                    return hit ? resolveStageOptionDisplayLabel(hit) : code
                })
                .filter(Boolean)
            return <PaperFormReadonly>{labels.length ? labels.join('; ') : '—'}</PaperFormReadonly>
        }
        return <PaperFormReadonly>{text === '-' ? '—' : text}</PaperFormReadonly>
    }

    if (attr.valueType === 'BOOLEAN') {
        return (
            <PaperFormYesNo
                name={`paper-attr-bool-${attr.id}`}
                value={coerceBooleanFormDisplay(value)}
                onChange={(v) =>
                    onChange?.(normalizeBooleanFieldValue(v, { mandatory }))
                }
                disabled={disabled}
                mandatory={mandatory}
            />
        )
    }

    if (attr.valueType === 'TRUE_ONLY') {
        const on = coerceBooleanFormDisplay(value) === 'true'
        return (
            <PaperFormBooleanCheck
                id={`paper-attr-to-${attr.id}`}
                aria-label={attr.name}
                checked={on}
                disabled={disabled}
                onChange={(checked) =>
                    onChange?.(
                        normalizeBooleanFieldValue(checked ? 'true' : '', { trueOnly: true })
                    )
                }
            />
        )
    }

    if (attributeIsDatePickerDob(attr) || attr.valueType === 'DATE') {
        return (
            <DatePicker
                date={value}
                setDate={onChange}
                placeholder="dd/MM/yyyy"
                disabled={disabled}
            />
        )
    }

    if (opts.length > 0) {
        const variant = attributeOptionSetUiVariant(attr)
        const isMulti = variant === 'VERTICAL_MULTI' || variant === 'HORIZONTAL_MULTI'
        if (isMulti) {
            return (
                <PaperFormCheckboxList
                    options={opts}
                    value={value}
                    onChange={onChange}
                    disabled={disabled}
                    layout={resolvePaperRadioLayout(opts, {
                        minTwoColumn: 6,
                        variant: attributeOptionSetUiVariant(attr),
                    })}
                />
            )
        }
        return (
            <PaperFormRadioGroup
                name={`paper-attr-opt-${attr.id}`}
                value={value}
                options={opts}
                onChange={onChange}
                disabled={disabled}
                layout={resolvePaperRadioLayout(opts, {
                    variant: attributeOptionSetUiVariant(attr),
                })}
                allowEmpty={!mandatory}
            />
        )
    }

    const handleChange = (val) => {
        if (isNameField) {
            val = val.replace(/[^\u1780-\u17FF\s]/g, '')
        }
        onChange?.(val)
    }

    const inputLine = (
        <PaperFormTextLine
            value={value ?? ''}
            onChange={handleChange}
            disabled={disabled}
            type={getInputTypeForValueType(attr.valueType)}
        />
    )

    if (isNameField) {
        return (
            <div className="relative w-full">
                {inputLine}
                <div className="absolute right-0 top-0 flex h-full items-end justify-center pb-1 pr-1">
                    <KhmerVirtualKeyboard 
                        onInsert={(char) => {
                            handleChange((value || '') + char)
                        }}
                        onBackspace={() => {
                            const current = value || ''
                            handleChange(current.slice(0, -1))
                        }}
                    />
                </div>
            </div>
        )
    }

    return inputLine
}

