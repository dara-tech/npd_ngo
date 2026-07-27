import { normalizeProgramMetadata } from "../src/lib/normalizeProgramMetadata";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const input = {
  id: "prog1",
  displayName: "Test Program",
  programStages: [
    {
      id: "stageB",
      displayName: "Stage B",
      sortOrder: 2,
      programStageDataElements: [
        {
          sortOrder: 2,
          compulsory: false,
          dataElement: { id: "de2", displayName: "Field 2" },
        },
      ],
      programStageSections: [
        {
          id: "sec2",
          displayName: "Section 2",
          sortOrder: 2,
          dataElements: [{ id: "de2" }],
        },
        {
          id: "sec1",
          displayName: "Section 1",
          sortOrder: 1,
          dataElements: [{ id: "deOnlyInSection", displayName: "Section-only DE" }],
        },
      ],
    },
    {
      id: "stageA",
      displayName: "Stage A",
      sortOrder: 1,
      programStageDataElements: [],
      programStageSections: [],
    },
  ],
};

const out = normalizeProgramMetadata(structuredClone(input));

assert(out.programStages[0].id === "stageA", "stages sorted by sortOrder");
assert(out.programStages[1].id === "stageB", "stage B second");

const stageB = out.programStages[1];
assert(stageB.programStageSections[0].id === "sec1", "sections sorted by sortOrder");
assert(stageB.programStageSections[1].id === "sec2", "section 2 second");

const psdeIds = stageB.programStageDataElements.map(
  (p: any) => p.dataElement.id
);
assert(psdeIds.includes("de2"), "existing PSDE kept");
assert(psdeIds.includes("deOnlyInSection"), "section-only DE merged into PSDEs");
assert(
  stageB.programStageDataElements[0].dataElement.id === "de2",
  "PSDEs sorted by sortOrder"
);

console.log("normalizeProgramMetadata: all tests passed");
