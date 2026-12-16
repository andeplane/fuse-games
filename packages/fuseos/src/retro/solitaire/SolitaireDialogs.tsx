import type { ReactNode } from "react";
import { useState } from "react";
import { CardBack } from "./cardArt";
import { CARD_BACKS } from "./cardBacks";
import type { DrawCount, Scoring, SolitaireOptions } from "./solitaireRules";
type DialogProps = { title: string; children: ReactNode };

export function Dialog({ title, children }: DialogProps) {
  return (
    <div
      role="dialog"
      aria-label={title}
      className="window absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
      style={{ minWidth: 220 }}
    >
      <div className="title-bar">
        <div className="title-bar-text">{title}</div>
      </div>
      <div className="window-body flex flex-col gap-3">{children}</div>
    </div>
  );
}

type DeckDialogProps = {
  current: number;
  onOk: (design: number) => void;
  onCancel: () => void;
};

export function DeckDialog({ current, onOk, onCancel }: DeckDialogProps) {
  const [chosen, setChosen] = useState(current);
  return (
    <Dialog title="Select Card Back">
      <div className="grid grid-cols-6 gap-1">
        {CARD_BACKS.map((design, i) => (
          <button
            key={design.name}
            type="button"
            aria-label={design.name}
            aria-pressed={chosen === i}
            className="p-0"
            style={{
              minWidth: 0,
              minHeight: 0,
              padding: 2,
              boxShadow: "none",
              background: "transparent",
              border: `2px solid ${chosen === i ? "#000" : "transparent"}`,
            }}
            onClick={() => setChosen(i)}
            onDoubleClick={() => onOk(i)}
          >
            <CardBack design={i} />
          </button>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="default" onClick={() => onOk(chosen)}>
          OK
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}

type OptionsDialogProps = {
  current: SolitaireOptions;
  onOk: (options: SolitaireOptions) => void;
  onCancel: () => void;
};

const DRAW_CHOICES: { value: DrawCount; label: string }[] = [
  { value: 1, label: "Draw one" },
  { value: 3, label: "Draw three" },
];
const SCORING_CHOICES: { value: Scoring; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "vegas", label: "Vegas" },
  { value: "none", label: "None" },
];

export function OptionsDialog({ current, onOk, onCancel }: OptionsDialogProps) {
  const [draft, setDraft] = useState(current);
  return (
    <Dialog title="Options">
      <div className="flex gap-4">
        <fieldset>
          <legend>Draw</legend>
          {DRAW_CHOICES.map((choice) => (
            <div key={choice.value} className="field-row">
              <input
                id={`solitaire-draw-${choice.value}`}
                type="radio"
                name="solitaire-draw"
                checked={draft.draw === choice.value}
                onChange={() => setDraft({ ...draft, draw: choice.value })}
              />
              <label htmlFor={`solitaire-draw-${choice.value}`}>
                {choice.label}
              </label>
            </div>
          ))}
        </fieldset>
        <fieldset>
          <legend>Scoring</legend>
          {SCORING_CHOICES.map((choice) => (
            <div key={choice.value} className="field-row">
              <input
                id={`solitaire-scoring-${choice.value}`}
                type="radio"
                name="solitaire-scoring"
                checked={draft.scoring === choice.value}
                onChange={() => setDraft({ ...draft, scoring: choice.value })}
              />
              <label htmlFor={`solitaire-scoring-${choice.value}`}>
                {choice.label}
              </label>
            </div>
          ))}
        </fieldset>
      </div>
      <div className="field-row">
        <input
          id="solitaire-timed"
          type="checkbox"
          checked={draft.timed}
          onChange={(event) =>
            setDraft({ ...draft, timed: event.target.checked })
          }
        />
        <label htmlFor="solitaire-timed">Timed game</label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="default" onClick={() => onOk(draft)}>
          OK
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </Dialog>
  );
}
