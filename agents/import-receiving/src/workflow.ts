// Temporal entry point. Bundled into the workflow sandbox — keep it this small.
import { makeWorkflow } from "@meridian/agent-skeleton/temporal/workflow";
import { OUTCOMES } from "./generated/spec-ref";
import { ESCALATION_OUTCOME, process } from "./process";

export const importReceiving = makeWorkflow({ process, outcomes: OUTCOMES, escalationOutcome: ESCALATION_OUTCOME });
