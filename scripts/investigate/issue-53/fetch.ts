/** Download (and cache) every report and JSON feed for the sampled games. */
import { getJson, getReport, JSON_KINDS, REPORT_CODES } from './cache.ts';
import { sampleGames } from './sample.ts';

const games = sampleGames();
console.log(`${games.length} games`);
let done = 0;
for (const game of games) {
   for (const kind of JSON_KINDS) await getJson(game.id, kind);
   for (const code of REPORT_CODES) await getReport(game.id, code);
   done++;
   if (done % 10 === 0) console.log(`${done}/${games.length}`);
}
console.log('done');
