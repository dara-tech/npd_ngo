import { useState, useEffect, useRef } from 'react'
import { evaluateRules } from '../lib/ruleEngine/ruleEngine'

const EMPTY_EFFECTS = Object.freeze({
    hiddenFields: new Set(),
    assignedValues: {},
    hiddenProgramStages: new Set(),
    hiddenSectionIds: new Set(),
    mandatoryFieldIds: new Set(),
    ruleWarnings: [],
    ruleErrors: [],
    hiddenOptionsByField: {},
});

/** Debounce delay for rule re-eval while typing (ms). First paint stays sync. */
const RULES_DEBOUNCE_MS = 120;

/**
 * Client-side program rules for registration and tracker profile/event forms.
 * Debounces evaluation while typing so keystrokes stay responsive.
 * Avoids JSON.stringify/parse on every keystroke — reads latest values from a ref.
 */
export const useProgramRules = (metadata, formValues, context = {}) => {
    const { programStageId = null, ruleVarContext = null, dhis2Context = null } = context
    const [ruleEffects, setRuleEffects] = useState(() => EMPTY_EFFECTS)
    const timerRef = useRef(null)
    const firstEvalRef = useRef(true)
    const metaRef = useRef(metadata)
    const formValuesRef = useRef(formValues)
    const ctxRef = useRef({ programStageId, ruleVarContext, dhis2Context })

    formValuesRef.current = formValues
    ctxRef.current = { programStageId, ruleVarContext, dhis2Context }

    useEffect(() => {
        if (metaRef.current !== metadata) {
            firstEvalRef.current = true
            metaRef.current = metadata
        }

        const rules = metadata?.programRules || metadata?.rules || [];
        const variables = metadata?.programRuleVariables || metadata?.ruleVariables || [];

        if (!rules.length) {
            setRuleEffects(EMPTY_EFFECTS)
            return
        }

        const run = () => {
            try {
                const { programStageId: stageId, ruleVarContext: rvc, dhis2Context: d2c } =
                    ctxRef.current
                const effects = evaluateRules({
                    rules,
                    variables,
                    formValues: formValuesRef.current || {},
                    programStageId: stageId,
                    sectionIdToProgramStageId: metadata.sectionIdToProgramStageId || null,
                    dataElements: metadata.dataElements || null,
                    attributes: metadata.attributes || null,
                    ruleVarContext: rvc,
                    dhis2Context: d2c,
                })
                setRuleEffects(effects)
            } catch (e) {
                console.error('[Capture] Program rules evaluation failed', e)
                setRuleEffects(EMPTY_EFFECTS)
            }
        }

        if (firstEvalRef.current) {
            firstEvalRef.current = false
            run()
            return
        }

        if (timerRef.current) clearTimeout(timerRef.current)
        timerRef.current = setTimeout(run, RULES_DEBOUNCE_MS)

        return () => {
            if (timerRef.current) clearTimeout(timerRef.current)
        }
    }, [metadata, formValues, programStageId, ruleVarContext, dhis2Context])

    return ruleEffects
}
