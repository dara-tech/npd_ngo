/**
 * Workflow step tests — run: npx tsx scripts/test-workflow.ts
 */
import {
  WORKFLOW,
  normalizeWorkflowStatus,
  allowedActions,
  nextStatusForAction,
  matchesQueueFilter,
  workflowLabel,
  type WorkflowAction,
} from "../src/lib/workflow";

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

function assertEq<T>(actual: T, expected: T, msg: string) {
  assert(
    JSON.stringify(actual) === JSON.stringify(expected),
    `${msg} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`
  );
}

function assertIncludes(arr: string[], item: string, msg: string) {
  assert(arr.includes(item), `${msg} — expected "${item}" in [${arr.join(", ")}]`);
}

function assertNotIncludes(arr: string[], item: string, msg: string) {
  assert(!arr.includes(item), `${msg} — did not expect "${item}" in [${arr.join(", ")}]`);
}

const OW = ["OW - Data Entry"];
const MANAGER = ["Manager"];
const NCHAD = ["NCHAD Approver"];
const ADMIN = ["Superuser"];

console.log("\n=== 1. Status normalization ===");
assertEq(normalizeWorkflowStatus("DRAFT"), WORKFLOW.DRAFT, "DRAFT");
assertEq(normalizeWorkflowStatus("PENDING"), WORKFLOW.NEW, "PENDING → NEW");
assertEq(normalizeWorkflowStatus("APPROVED"), WORKFLOW.APPROVED_L1, "legacy APPROVED → L1");
assertEq(normalizeWorkflowStatus("SYNCED"), WORKFLOW.SYNCED, "SYNCED");
assertEq(normalizeWorkflowStatus("REJECT"), WORKFLOW.REJECTED, "REJECT → REJECTED");

console.log("\n=== 2. Happy path actions by role ===");
// 0 Draft — OW
{
  const a = allowedActions(WORKFLOW.DRAFT, OW);
  assertIncludes(a, "submit", "OW can submit Draft");
  assertNotIncludes(a, "approve_l1", "OW cannot approve L1 from Draft");
  assertEq(nextStatusForAction("submit"), WORKFLOW.NEW, "submit → NEW");
}
// 1 New — Manager
{
  const a = allowedActions(WORKFLOW.NEW, MANAGER);
  assertIncludes(a, "approve_l1", "Manager can approve L1");
  assertIncludes(a, "reject", "Manager can reject New");
  assertNotIncludes(a, "approve_l2", "Manager cannot approve L2");
  assertEq(nextStatusForAction("approve_l1"), WORKFLOW.APPROVED_L1, "approve_l1 → APPROVED_L1");
}
// 4 L1 — NCHAD
{
  const a = allowedActions(WORKFLOW.APPROVED_L1, NCHAD);
  assertIncludes(a, "approve_l2", "NCHAD can approve L2");
  assertIncludes(a, "reject", "NCHAD can reject L1");
  assertNotIncludes(a, "approve_l1", "NCHAD cannot approve L1");
  assertEq(nextStatusForAction("approve_l2"), WORKFLOW.APPROVED_L2, "approve_l2 → APPROVED_L2");
}
// 5 L2 — sync
{
  const a = allowedActions(WORKFLOW.APPROVED_L2, NCHAD);
  assertIncludes(a, "sync", "NCHAD can sync after L2");
  assertEq(nextStatusForAction("sync"), WORKFLOW.SYNCED, "sync → SYNCED");
}

console.log("\n=== 3. Simulate full happy path state machine ===");
{
  let status: string = WORKFLOW.DRAFT;
  const steps: { role: string[]; action: WorkflowAction; expect: string }[] = [
    { role: OW, action: "submit", expect: WORKFLOW.NEW },
    { role: MANAGER, action: "approve_l1", expect: WORKFLOW.APPROVED_L1 },
    { role: NCHAD, action: "approve_l2", expect: WORKFLOW.APPROVED_L2 },
    { role: NCHAD, action: "sync", expect: WORKFLOW.SYNCED },
  ];
  for (const step of steps) {
    const allowed = allowedActions(status, step.role);
    assertIncludes(allowed, step.action, `${status} + ${step.role[0]} → ${step.action}`);
    const next = nextStatusForAction(step.action, status);
    assertEq(next, step.expect as any, `transition ${status} --${step.action}--> ${step.expect}`);
    status = next!;
  }
  assertEq(status, WORKFLOW.SYNCED, "ends at SYNCED");
}

console.log("\n=== 4. Reject → Correct → re-approve path ===");
{
  let status: string = WORKFLOW.NEW;
  // Manager rejects
  assertIncludes(allowedActions(status, MANAGER), "reject", "Manager rejects New");
  status = nextStatusForAction("reject")!;
  assertEq(status, WORKFLOW.REJECTED, "→ REJECTED");

  // OW corrects
  assertIncludes(allowedActions(status, OW), "correct", "OW can correct");
  status = nextStatusForAction("correct")!;
  assertEq(status, WORKFLOW.CORRECTED, "→ CORRECTED");

  // Manager approves corrected
  assertIncludes(allowedActions(status, MANAGER), "approve_l1", "Manager approves Corrected");
  status = nextStatusForAction("approve_l1")!;
  assertEq(status, WORKFLOW.APPROVED_L1, "→ APPROVED_L1");

  // NCHAD rejects
  assertIncludes(allowedActions(status, NCHAD), "reject", "NCHAD rejects L1");
  status = nextStatusForAction("reject")!;
  assertEq(status, WORKFLOW.REJECTED, "→ REJECTED again");
}

console.log("\n=== 5. Forbidden transitions ===");
assertNotIncludes(allowedActions(WORKFLOW.DRAFT, MANAGER), "approve_l1", "Manager cannot act on Draft");
assertNotIncludes(allowedActions(WORKFLOW.NEW, NCHAD), "approve_l2", "NCHAD cannot skip Manager");
assertNotIncludes(allowedActions(WORKFLOW.APPROVED_L1, MANAGER), "approve_l2", "Manager cannot do NCHAD step");
assertNotIncludes(allowedActions(WORKFLOW.SYNCED, ADMIN), "approve_l1", "No approve on Synced");
assertNotIncludes(allowedActions(WORKFLOW.NEW, OW), "approve_l1", "OW cannot approve");

console.log("\n=== 6. Admin can do Manager + NCHAD ===");
assertIncludes(allowedActions(WORKFLOW.NEW, ADMIN), "approve_l1", "Admin L1");
assertIncludes(allowedActions(WORKFLOW.APPROVED_L1, ADMIN), "approve_l2", "Admin L2");

console.log("\n=== 7. Queue filters ===");
assert(matchesQueueFilter(WORKFLOW.DRAFT, "draft", OW), "draft filter");
assert(matchesQueueFilter(WORKFLOW.NEW, "manager", MANAGER), "manager queue gets NEW");
assert(matchesQueueFilter(WORKFLOW.CORRECTED, "manager", MANAGER), "manager queue gets CORRECTED");
assert(matchesQueueFilter(WORKFLOW.APPROVED_L1, "nchad", NCHAD), "nchad queue gets L1");
assert(matchesQueueFilter(WORKFLOW.REJECTED, "rejected", OW), "rejected filter");
assert(matchesQueueFilter(WORKFLOW.SYNCED, "synced", OW), "synced filter");
assert(matchesQueueFilter(WORKFLOW.NEW, "mine", MANAGER), "Manager mine includes NEW");
assert(!matchesQueueFilter(WORKFLOW.DRAFT, "manager", MANAGER), "Draft not in manager queue");
assert(!matchesQueueFilter(WORKFLOW.NEW, "nchad", NCHAD), "NEW not in nchad queue");

console.log("\n=== 8. Labels (EN) ===");
assertEq(workflowLabel(WORKFLOW.DRAFT), "Draft", "label Draft");
assertEq(workflowLabel(WORKFLOW.NEW), "New/Completed", "label New");
assertEq(workflowLabel(WORKFLOW.REJECTED), "Rejected", "label Rejected");
assertEq(workflowLabel(WORKFLOW.CORRECTED), "Corrected", "label Corrected");
assert(workflowLabel(WORKFLOW.APPROVED_L1, { approverL1: "sok" }).includes("sok"), "L1 shows approver");
assert(workflowLabel(WORKFLOW.APPROVED_L2, { approverL2: "nchad1" }).includes("nchad1"), "L2 shows approver");
assertEq(workflowLabel(WORKFLOW.SYNCED), "Synced", "label Synced");

console.log("\n=== 9. Codes 0–5 ===");
import { WORKFLOW_CODE } from "../src/lib/workflow";
assertEq(WORKFLOW_CODE.DRAFT, 0, "0 Draft");
assertEq(WORKFLOW_CODE.NEW, 1, "1 New");
assertEq(WORKFLOW_CODE.REJECTED, 2, "2 Reject");
assertEq(WORKFLOW_CODE.CORRECTED, 3, "3 Corrected");
assertEq(WORKFLOW_CODE.APPROVED_L1, 4, "4 Manager approve");
assertEq(WORKFLOW_CODE.APPROVED_L2, 5, "5 NCHAD approve");
assertEq(WORKFLOW_CODE.SYNCED, 5, "Synced shares code 5");

console.log(`\n==============================`);
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log(`==============================\n`);
process.exit(failed > 0 ? 1 : 0);
