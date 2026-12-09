import { compileCandidate as build } from '../candidates/node_modules/@sublimate-demo/seep/scripts/candidate-build.mjs';

// Use the same pinned compiler as the Seep grader, including its browser
// dependencies and notices. The gallery distributes only its JavaScript.
export function compileCandidate(source) {
  return build(source).javascript;
}
