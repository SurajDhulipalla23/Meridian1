import { useId } from "react";

interface Props {
  description: string;
  onDescriptionChange: (description: string) => void;
}

/** Shown in the inspector when nothing is selected: the process description and how the whiteboard works. */
export function ProcessOverview({ description, onDescriptionChange }: Props) {
  const descriptionId = useId();
  return (
    <div className="inspector__section">
      <header className="inspector__header">
        <h2>About this process</h2>
      </header>
      <div className="field">
        <label htmlFor={descriptionId}>What is this process for?</label>
        <textarea
          id={descriptionId}
          rows={4}
          value={description}
          placeholder="A sentence or two, in your own words"
          onChange={(event) => onDescriptionChange(event.target.value)}
        />
      </div>

      <h3 className="inspector__subheading">How it works</h3>
      <ol className="steps">
        <li>Add cards for what happens, and connect them in order.</li>
        <li>Select a card or a connection to fill in its details here.</li>
        <li>Ask the AI to review. Its questions appear as numbered pins on the cards.</li>
        <li>Answer the questions, or change the whiteboard, then review again.</li>
        <li>When nothing important is left open, submit.</li>
      </ol>
    </div>
  );
}
