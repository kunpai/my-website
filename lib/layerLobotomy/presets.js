// Chosen from the Phase 1 grid and rechecked on the Q8_0 model the page runs
// (output is deterministic, so visitors see the same text).
import { ones } from './gates.js';

const set = (layer, g) => {
  const gates = ones();
  gates[layer] = g;
  return gates;
};

export const PRESETS = [
  { id: 'l0', label: 'Lose layer 0', prompt: 'What is the capital of France?', gates: set(0, 0) },
  { id: 'l8', label: 'Overthink the maths', prompt: 'What is 12 plus 7?', gates: set(8, 2) },
  { id: 'l13', label: 'Penguin brain', prompt: 'Give me a fun fact about penguins.', gates: set(13, 0) },
  { id: 'l16', label: 'Fruit salad', prompt: 'List three fruits that are red.', gates: set(16, -1) },
];
