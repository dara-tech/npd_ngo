import React from 'react'
import i18n from '@dhis2/d2-i18n'
import { booleanUiVariant, stageOptionSetUiVariant } from '../../lib/stageFieldRender'
import { resolvePaperRadioLayout } from '../../lib/paperFormLayout'
import { formatEventDataValueForDisplay } from '../../lib/eventDataValues'
import { getInputTypeForValueType } from '../../lib/fieldValidation'
import { resolveStageOptionDisplayLabel } from '../../lib/stageFieldLabelI18n'
import {
    coerceBooleanFormDisplay,
    isBooleanYesNoOptionSet,
    normalizeBooleanFieldValue,
} from '../../lib/paperFormBoolean'
import { DatePicker } from '../ui/date-picker'
import { PartnerSmhCodeSearchField } from '../stage/PartnerSmhCodeSearchField'
import { isPartnerSmhCodeStageField } from '../../lib/partnerSmhField'
import {
    PaperFormCheckboxList,
    PaperFormRadioGroup,
    PaperFormReadonly,
    PaperFormTextLine,
    PaperFormYesNo,
    PaperFormBooleanCheck,
} from './PaperFormControls'
import { codeOf, valueMatchesOption } from '../ui/option-set-pill-group'

const RISK_RESULT_DE = 'MBizmGFOeZg'

function readOnlyText(raw, de) {
    const text = formatEventDataValueForDisplay(raw, de)
    return text || i18n.t('Not answered')
}

function filterVisibleOptions(de, hiddenOptionIds, hiddenOptionCodes) {
    return (de?.optionSet?.options || []).filter(
        (o) => !hiddenOptionIds?.has?.(o.id) && !hiddenOptionCodes?.has?.(o.code)
    )
}

/**
 * Renders one DE control in true paper style (○ □ underline).
 */
export function PaperFormField({
    de,
    value,
    onChange,
    disabled = false,
    readOnly = false,
    mandatory = false,
    hiddenOptionIds,
    hiddenOptionCodes,
    partnerSmhProps = null,
}) {
    if (!de?.id) return null

    const showReadOnly = readOnly || disabled
    const opts = filterVisibleOptions(de, hiddenOptionIds, hiddenOptionCodes)
    const emitBoolean = (v) => onChange?.(normalizeBooleanFieldValue(v, { mandatory }))
    const emitValue = (v) => {
        if (de.valueType === 'BOOLEAN') {
            onChange?.(normalizeBooleanFieldValue(v, { mandatory }))
            return
        }
        onChange?.(v)
    }

    if (isPartnerSmhCodeStageField(de) && partnerSmhProps && !showReadOnly) {
        return (
            <PartnerSmhCodeSearchField
                value={value}
                onChange={onChange}
                disabled={disabled}
                {...partnerSmhProps}
            />
        )
    }

    if (showReadOnly) {
        if (de.valueType === 'BOOLEAN' || de.valueType === 'TRUE_ONLY') {
            const on = coerceBooleanFormDisplay(value) === 'true'
            const off = coerceBooleanFormDisplay(value) === 'false'
            if (on) return <PaperFormReadonly>{i18n.t('Yes')}</PaperFormReadonly>
            if (off) return <PaperFormReadonly>{i18n.t('No')}</PaperFormReadonly>
            return <PaperFormReadonly />
        }
        if (opts.length) {
            const hit = opts.find((o) => valueMatchesOption(value, o))
            return (
                <PaperFormReadonly>
                    {hit
                        ? resolveStageOptionDisplayLabel(hit)
                        : readOnlyText(value, de)}
                </PaperFormReadonly>
            )
        }
        return <PaperFormReadonly>{readOnlyText(value, de)}</PaperFormReadonly>
    }

    if (de.valueType === 'TRUE_ONLY') {
        const on = coerceBooleanFormDisplay(value) === 'true'
        return (
            <PaperFormBooleanCheck
                id={`paper-to-${de.id}`}
                aria-label={de.displayName || de.name}
                checked={on}
                disabled={disabled}
                onChange={(checked) =>
                    onChange?.(normalizeBooleanFieldValue(checked ? 'true' : '', { trueOnly: true }))
                }
            />
        )
    }

    if (de.valueType === 'BOOLEAN') {
        const boolDisplay = coerceBooleanFormDisplay(value)

        if (opts.length >= 2 && !isBooleanYesNoOptionSet(opts)) {
            return (
                <PaperFormRadioGroup
                    name={`paper-bool-opt-${de.id}`}
                    value={coerceBooleanFormDisplay(value)}
                    options={opts}
                    onChange={emitValue}
                    disabled={disabled}
                    layout={resolvePaperRadioLayout(opts, {
                        variant: booleanUiVariant(de),
                    })}
                    allowEmpty={!mandatory}
                />
            )
        }

        /* Capture default: ○ ទេ  ○ បាទ/ចាស (incl. DHIS2 true/false option sets). */
        return (
            <PaperFormYesNo
                name={`paper-bool-${de.id}`}
                value={boolDisplay}
                onChange={emitBoolean}
                disabled={disabled}
                mandatory={mandatory}
            />
        )
    }

    if (de.valueType === 'DATE') {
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
        const variant = stageOptionSetUiVariant(de)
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
                        variant: stageOptionSetUiVariant(de),
                    })}
                />
            )
        }
        return (
            <PaperFormRadioGroup
                name={`paper-opt-${de.id}`}
                value={value}
                options={opts}
                onChange={onChange}
                disabled={disabled}
                layout={resolvePaperRadioLayout(opts, {
                    variant: stageOptionSetUiVariant(de),
                })}
                allowEmpty={!mandatory && de.id !== RISK_RESULT_DE}
            />
        )
    }

    return (
        <PaperFormTextLine
            value={value ?? ''}
            onChange={onChange}
            disabled={disabled}
            type={getInputTypeForValueType(de.valueType)}
        />
    )
}
