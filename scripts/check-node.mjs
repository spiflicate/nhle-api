/**
 * Check that the built package works on the Node that runs this, so CI can
 * try the lowest versions `engines` allows:
 *
 *    node scripts/check-node.mjs
 *
 * Plain JavaScript, because those versions can't run TypeScript. Loads the
 * package by name, so through its `exports`, as ESM and CommonJS. Then makes
 * one valid and one invalid call, with `fetch` stubbed.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as esm from 'nhle-api';
import * as toolkitEsm from 'nhle-api/toolkit';

const require = createRequire(import.meta.url);
const builds = [
   ['ESM', esm, toolkitEsm],
   ['CommonJS', require('nhle-api'), require('nhle-api/toolkit')],
];

const body = { id: 1 };
globalThis.fetch = async () => Response.json(body);

for (const [name, lib, toolkit] of builds) {
   const landing = await lib.gc.game.landing(2023020001);
   assert.deepEqual(landing, { success: true, data: body }, name);
   const invalid = await lib.gc.game.landing(-1);
   assert.equal(invalid.success, false, name);
   assert.ok(invalid.error instanceof lib.ValidationError, name);
   assert.equal(toolkit.normalizeAbbrev('TOR'), 'TOR', name);
   console.log(`${name} works on Node ${process.version}`);
}
