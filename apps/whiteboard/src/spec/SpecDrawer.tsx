import { useEffect, useState } from "react";
import type { Assumption } from "@meridian/spec";
import { api, type SpecSummary, type StoredSpec } from "../api/client";
import { formatDateTime, shortHash } from "../format";

const SOURCE_LABEL: Record<Assumption["source"], string> = {
  answer_accepted: "Your answer",
  canvas_updated: "Settled by a change to the whiteboard",
  implementer: "Settled by the Meridian team",
};

interface Props {
  /** Every submitted version of this board, oldest first. */
  versions: SpecSummary[];
  specId: string;
  onSelect: (specId: string) => void;
  onClose: () => void;
}

/** A submitted, frozen version of the board: what was agreed, plus the raw record for whoever builds from it. */
export function SpecDrawer({ versions, specId, onSelect, onClose }: Props) {
  const [loaded, setLoaded] = useState<{ spec: StoredSpec } | { error: string } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    setLoaded(null);
    api.getSpec(specId).then(
      (spec) => isCurrent && setLoaded({ spec }),
      (cause: Error) => isCurrent && setLoaded({ error: cause.message }),
    );
    return () => {
      isCurrent = false;
    };
  }, [specId]);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label="Submitted version" onClick={(event) => event.stopPropagation()}>
        <header className="drawer__header">
          <h2>Submitted versions</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="drawer__versions" role="tablist" aria-label="Version">
          {versions.map((version) => (
            <button
              key={version.specId}
              type="button"
              role="tab"
              aria-selected={version.specId === specId}
              className={`filter ${version.specId === specId ? "filter--on" : ""}`}
              onClick={() => onSelect(version.specId)}
            >
              v{version.version}
            </button>
          ))}
        </div>

        {loaded === null && <p className="muted">Loading…</p>}
        {loaded && "error" in loaded && (
          <p className="picker__error" role="alert">
            Couldn't load this version. {loaded.error}
          </p>
        )}
        {loaded && "spec" in loaded && <SpecDetails spec={loaded.spec} />}
      </aside>
    </div>
  );
}

function SpecDetails({ spec }: { spec: StoredSpec }) {
  const counts: [string, number][] = [
    ["Cards", spec.cards.length],
    ["Connections", spec.connections.length],
    ["Agreed answers", spec.assumptions.length],
    ["Ruled out", spec.outOfScope.length],
    ["Still open", spec.openQuestions.length],
    ["Review rounds", spec.review.rounds],
  ];

  return (
    <>
      <section className="spec-summary">
        <h3>
          {spec.process.name} <span className="spec-summary__version">v{spec.version}</span>
        </h3>
        <p className="muted">
          Submitted {formatDateTime(spec.frozenAt)} · Fingerprint <code title={spec.contentHash}>{shortHash(spec.contentHash)}</code>
        </p>
        <p className={`integrity ${spec.intact ? "integrity--ok" : "integrity--broken"}`}>
          {spec.intact
            ? "Verified: this version is exactly as it was submitted."
            : "Warning: this record no longer matches its fingerprint. It may have been altered after it was submitted."}
        </p>
        <dl className="counts">
          {counts.map(([label, count]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h3>What was agreed</h3>
        {spec.assumptions.length === 0 ? (
          <p className="muted">No questions were raised and settled for this version.</p>
        ) : (
          <ul className="agreed">
            {spec.assumptions.map((assumption) => (
              <li key={assumption.id}>
                <span className="agreed__about">{assumption.about.title}</span>
                <p className="agreed__question">{assumption.question}</p>
                <p className="agreed__answer">{assumption.answer}</p>
                <span className="muted">{SOURCE_LABEL[assumption.source]}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {spec.outOfScope.length > 0 && (
        <section>
          <h3>Ruled out as not relevant</h3>
          <ul className="agreed">
            {spec.outOfScope.map((item) => (
              <li key={item.commentId}>
                <p className="agreed__question">{item.question}</p>
                <p className="agreed__answer">{item.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {spec.openQuestions.length > 0 && (
        <section>
          <h3>Still open</h3>
          <p className="muted">These weren't settled. Whoever builds from this version must ask rather than guess.</p>
          <ul className="agreed">
            {spec.openQuestions.map((item) => (
              <li key={item.commentId}>
                <p className="agreed__question">{item.question}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <RawSpec spec={spec} />
    </>
  );
}

/** The exact stored record, for the engineer or coding agent that builds from it. */
function RawSpec({ spec }: { spec: StoredSpec }) {
  const [copied, setCopied] = useState(false);
  // `intact` is computed by the server on read; it is not part of the frozen record.
  const { intact: _intact, ...frozen } = spec;
  const json = JSON.stringify(frozen, null, 2);

  const copy = async () => {
    await navigator.clipboard.writeText(json);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${spec.boardId}-v${spec.version}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <details className="raw-spec">
      <summary>Technical record (JSON)</summary>
      <div className="raw-spec__actions">
        <button type="button" className="button button--small" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="button button--small" onClick={download}>
          Download
        </button>
      </div>
      <pre>{json}</pre>
    </details>
  );
}
