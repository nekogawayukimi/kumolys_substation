// Images clés connues de l'éditeur (en ms), tenues à jour par la forme d'onde, pour les scripts
// (`aegisub.keyframes`) qui en ont besoin au moment où ils sont lancés.

let current: number[] = [];

export function setCurrentKeyframesMs(ms: number[]): void {
  current = ms;
}

export function getCurrentKeyframesMs(): number[] {
  return current;
}
