/** Run every comparison over the cached sample and print markdown tables. */
import { loadGame } from './load.ts';
import { analyzeRoster } from './roster.ts';
import { sampleGames } from './sample.ts';
import { exampleList, metricNames, table } from './stats.ts';
import { analyzeStrength } from './strength.ts';

let loaded = 0;
for (const sampled of sampleGames()) {
   const game = loadGame(sampled.id, sampled.kind);
   if (!game) continue;
   loaded++;
   analyzeStrength(game);
   analyzeRoster(game);
}
console.log(`games loaded: ${loaded}\n`);
const prefixes = [
   ...new Set(metricNames().map((m) => m.split('.')[0] ?? m)),
];
for (const prefix of prefixes) {
   console.log(`## ${prefix}\n`);
   console.log(table(`${prefix}.`));
   console.log(`\n${exampleList(`${prefix}.`)}\n`);
}
