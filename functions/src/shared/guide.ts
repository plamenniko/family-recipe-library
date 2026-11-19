export type GuideState = {
  phase: "idle" | "playing" | "paused";
  index: number;
  rate: number;
  mode: "full" | "instructions";
  nonce: number;
};

export type GuideAction =
  | { type: "play" }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "stop" }
  | { type: "prev" }
  | { type: "next" }
  | { type: "repeat" }
  | { type: "ended" }
  | { type: "rate"; rate: number }
  | { type: "mode"; mode: "full" | "instructions" };

export function initialGuide(): GuideState {
  return { phase: "idle", index: 0, rate: 1, mode: "instructions", nonce: 0 };
}

export function guideReduce(state: GuideState, action: GuideAction, length: number): GuideState {
  const last = Math.max(0, length - 1);
  switch (action.type) {
    case "play":
      if (length === 0) return { ...state, phase: "idle" };
      return { ...state, phase: "playing", nonce: state.nonce + 1 };
    case "pause":
      return state.phase === "playing" ? { ...state, phase: "paused" } : state;
    case "resume":
      return state.phase === "paused" ? { ...state, phase: "playing", nonce: state.nonce + 1 } : state;
    case "stop":
      return { ...state, phase: "idle", index: 0, nonce: state.nonce + 1 };
    case "prev":
      return { ...state, index: Math.max(0, state.index - 1), phase: "playing", nonce: state.nonce + 1 };
    case "next":
      return { ...state, index: Math.min(last, state.index + 1), phase: "playing", nonce: state.nonce + 1 };
    case "repeat":
      return { ...state, phase: "playing", nonce: state.nonce + 1 };
    case "ended": {
      if (state.index >= last) return { ...state, phase: "idle" };
      return { ...state, index: state.index + 1, phase: "playing", nonce: state.nonce + 1 };
    }
    case "rate":
      return { ...state, rate: Math.min(1.6, Math.max(0.7, action.rate)) };
    case "mode":
      return { ...state, mode: action.mode, index: 0, phase: "idle" };
    default:
      return state;
  }
}

export function speechLines(input: {
  title: string;
  description: string;
  ingredients: { name: string; quantity: string | null; unit: string }[];
  steps: { text: string; note: string }[];
  mode: "full" | "instructions";
  sourceUrl?: string | null;
  notes?: string | null;
}): string[] {
  const lines: string[] = [];
  if (input.mode === "full") {
    if (input.title.trim()) lines.push(input.title.trim());
    if (input.description.trim()) lines.push(input.description.trim());
    for (const item of input.ingredients) {
      lines.push([item.quantity, item.unit, item.name].filter(Boolean).join(" "));
    }
  }
  input.steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.text}`.trim());
    if (step.note.trim()) lines.push(step.note.trim());
  });
  const url = input.sourceUrl?.trim();
  return lines.filter((line) => line && (!url || !line.includes(url)) && line !== input.notes);
}
