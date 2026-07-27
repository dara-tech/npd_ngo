import {
  collectMissingMandatoryFields,
  isEmptyValue,
  isFieldMandatory,
  isTruthyMandatoryFlag,
} from "../src/lib/validateMandatoryFields";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(isEmptyValue(""), "empty");
assert(isEmptyValue("  "), "whitespace");
assert(!isEmptyValue("x"), "text");
assert(isTruthyMandatoryFlag("TRUE"), "TRUE casing");
assert(isTruthyMandatoryFlag("Yes"), "Yes");
assert(isFieldMandatory({ mandatory: "TRUE" }, "a"), "mandatory TRUE");

// Same shape as UnifiedCaptureForm getActiveAttributes / events mapping
const profileFields = [
  {
    id: "teaName",
    displayName: "First Name",
    mandatory: true,
    compulsory: true,
  },
  {
    id: "teaOpt",
    displayName: "Optional",
    mandatory: false,
    compulsory: false,
  },
];

const stageFields = [
  {
    id: "deWeight",
    displayName: "Weight",
    mandatory: true,
    compulsory: true,
  },
  {
    id: "deNote",
    displayName: "Note",
    mandatory: false,
    compulsory: false,
  },
];

const metadata = {
  programTrackedEntityAttributes: [
    {
      mandatory: true,
      trackedEntityAttribute: { id: "teaName", displayName: "First Name" },
    },
    {
      mandatory: false,
      trackedEntityAttribute: { id: "teaOpt", displayName: "Optional" },
    },
  ],
  programStages: [
    {
      id: "stage1",
      programStageDataElements: [
        {
          compulsory: true,
          dataElement: { id: "deWeight", displayName: "Weight" },
        },
        {
          compulsory: false,
          dataElement: { id: "deNote", displayName: "Note" },
        },
      ],
    },
  ],
};

// Draft on profile with empty form — MUST block (uses rendered profileFields)
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: {},
    activeTab: "profile",
    mode: "draft",
    profileFields,
    stageFields,
  });
  assert(missing.length === 1, `draft profile expected 1, got ${missing.length}`);
  assert(missing[0].id === "teaName", "draft profile teaName");
}

// Draft on stage with empty profile — MUST still block profile mandatory
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: {},
    activeTab: "stage1",
    mode: "draft",
    profileFields,
    stageFields,
  });
  assert(
    missing.some((m) => m.id === "teaName"),
    "draft stage still requires profile mandatory"
  );
  assert(
    missing.some((m) => m.id === "deWeight"),
    "draft stage requires stage mandatory"
  );
}

// Draft on stage with profile filled, stage empty
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: { teaName: "Sok" },
    activeTab: "stage1",
    mode: "draft",
    profileFields,
    stageFields,
  });
  assert(missing.length === 1, "only weight missing");
  assert(missing[0].id === "deWeight", "deWeight");
}

// Submit empty — profile + stage
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: {},
    activeTab: "profile",
    mode: "submit",
    profileFields,
  });
  assert(missing.some((m) => m.id === "teaName"), "submit teaName");
  assert(missing.some((m) => m.id === "deWeight"), "submit deWeight");
}

// All filled — allow
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: { teaName: "Sok", deWeight: "60" },
    activeTab: "profile",
    mode: "submit",
    profileFields,
  });
  assert(missing.length === 0, "filled ok");
}

// Hidden mandatory skipped
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: {},
    activeTab: "profile",
    mode: "draft",
    profileFields,
    isFieldHidden: (id) => id === "teaName",
  });
  assert(missing.length === 0, "hidden skipped");
}

// Rule-mandatory without compulsory on rendered field
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: { teaName: "Sok" },
    activeTab: "stage1",
    mode: "draft",
    profileFields,
    stageFields,
    mandatoryFieldIds: new Set(["deNote"]),
  });
  assert(missing.some((m) => m.id === "deWeight"), "still weight");
  assert(missing.some((m) => m.id === "deNote"), "rule-mandatory note");
}

// Metadata-only path (no profileFields) still works
{
  const missing = collectMissingMandatoryFields({
    metadata,
    formData: {},
    activeTab: "profile",
    mode: "draft",
  });
  assert(missing.some((m) => m.id === "teaName"), "metadata path teaName");
}

// Simulate "save should be blocked" end-to-end decision
function wouldBlockSave(missing: { id: string }[]) {
  return missing.length > 0;
}
assert(
  wouldBlockSave(
    collectMissingMandatoryFields({
      metadata,
      formData: {},
      activeTab: "profile",
      mode: "draft",
      profileFields,
    })
  ),
  "SAVE MUST BE BLOCKED when mandatory empty"
);

console.log("validateMandatoryFields: all tests passed (including save-block)");
