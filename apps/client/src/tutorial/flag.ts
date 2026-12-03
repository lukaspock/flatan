// Remembers what the player decided about the tutorial, in localStorage under "catan.tutorial":
//   (missing)   never asked: show the first-run offer
//   later:<ms>  "Maybe later": ask again after a few days
//   never       "Don't ask again"
//   done        finished the tutorial
// The tutorial itself stays reachable from the menu and the help button whatever this says.
export const TUTORIAL_FLAG_KEY = 'catan.tutorial';

/** How long "Maybe later" keeps the offer away. */
export const LATER_MS = 3 * 24 * 60 * 60 * 1000;

export type TutorialFlag = 'done' | 'never' | `later:${number}`;

export function readFlag(): TutorialFlag | null {
  try {
    const raw = localStorage.getItem(TUTORIAL_FLAG_KEY);
    return raw === 'done' || raw === 'never' || (raw?.startsWith('later:') ?? false)
      ? (raw as TutorialFlag)
      : null;
  } catch {
    return 'never'; // no storage: never nag on every load
  }
}

export function writeFlag(flag: TutorialFlag): void {
  try {
    localStorage.setItem(TUTORIAL_FLAG_KEY, flag);
  } catch {
    /* storage blocked: nothing to remember */
  }
}

export const markLater = (now = Date.now()) => writeFlag(`later:${now}`);

/** Should the "New here?" offer pop up now? */
export function shouldOffer(now = Date.now(), flag = readFlag()): boolean {
  if (flag === null) return true;
  if (flag.startsWith('later:')) return now - Number(flag.slice(6)) > LATER_MS;
  return false;
}
