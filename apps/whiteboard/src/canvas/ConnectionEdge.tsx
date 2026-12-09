import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from "@xyflow/react";
import { CommentPin } from "../comments/CommentPin";
import type { ConnectionFlowEdge } from "./flowTypes";

/**
 * A connection between two cards. "Flow" connections (this, then that) are
 * solid with an arrow; "reference" connections (this uses that) are dashed and
 * grey. The label, e.g. the "yes" / "no" branch leaving a Rule, sits on the line.
 */
export function ConnectionEdge({ id, data, selected, markerEnd, sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition }: EdgeProps<ConnectionFlowEdge>) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const kind = data?.kind ?? "reference";

  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} interactionWidth={24} className={`connection connection--${kind} ${selected ? "connection--selected" : ""}`} />
      <EdgeLabelRenderer>
        <div className="connection__label-row" style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}>
          {data?.label && <span className="connection__label">{data.label}</span>}
          <CommentPin anchor={{ kind: "connection", id }} />
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
