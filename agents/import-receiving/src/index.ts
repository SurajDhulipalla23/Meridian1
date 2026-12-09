import { defineAgent } from "@meridian/agent-skeleton";
import { OUTCOMES, SPEC } from "./generated/spec-ref";
import { process } from "./process";
import { steps } from "./steps";

export { ESCALATION_OUTCOME } from "./process";

export const agent = defineAgent({ name: "import-receiving", spec: SPEC, outcomes: OUTCOMES, steps, process });
