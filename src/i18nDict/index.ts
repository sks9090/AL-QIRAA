import { A } from './a';
import { B } from './b';
import { C } from './c';
import { D } from './d';
import { E } from './e';
import { F } from './f';
import { G } from './g';
import { H } from './h';
import { I } from './i';
import { J } from './j';
import { K } from './k';
import { L } from './l';
import { M } from './m';

/** Merged UI dictionaries, keyed by the exact English source string.
 *  Later batches win on duplicate keys (same English, same meaning). */
export const DICT: Record<string, Record<string, string>> = {};
for (const batch of [A, B, C, D, E, F, G, H, I, J, K, L, M]) {
  for (const [lang, entries] of Object.entries(batch)) {
    DICT[lang] = { ...(DICT[lang] ?? {}), ...entries };
  }
}
export const BATCHES = { A, B, C, D, E, F, G, H, I, J, K, L, M };
