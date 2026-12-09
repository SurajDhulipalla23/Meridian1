import { ApplicationFailure } from "@temporalio/activity";
import type { StepMap } from "../agent";
import { FatalToolError } from "../errors";
import type { Tools } from "../tools/types";

/** Turn an agent's steps into Temporal activities with the tools bound in. */
export function toActivities(steps: StepMap, tools: Tools): Record<string, (arg: unknown) => Promise<unknown>> {
  return Object.fromEntries(
    Object.entries(steps).map(([name, step]) => [
      name,
      async (arg: unknown) => {
        try {
          return await step(tools, arg as never);
        } catch (e) {
          if (e instanceof FatalToolError) throw ApplicationFailure.nonRetryable(e.message, "FatalToolError");
          throw e; // anything else: let Temporal's retry policy decide
        }
      },
    ]),
  );
}
