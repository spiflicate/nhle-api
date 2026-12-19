/**
 * Where endpoint discovery looks, and the network calls to get there.
 *
 * - nhl.com's two single-page apps: their main bundle and every lazy
 *   chunk the webpack runtime lists.
 * - The spec documents the APIs used to serve (Jersey's
 *   application.wadl, OpenAPI). They 404 today; if one comes back it's
 *   the most complete list there is.
 * - The Stats API's `/config`, which lists every skater, goalie and team
 *   report.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
   chunkFiles,
   type Extracted,
   extractTemplates,
   type Template,
} from './extract.ts';
import type { Api } from './match.ts';

/** Generic client name, like the library's own requests */
const HEADERS = { 'User-Agent': 'nhle-api endpoint discovery' };

export interface App {
   /**
    * `web`: api-web.nhle.com, at the version each request states (v1
    * when it states none, as the site's request hook does); `stats`:
    * the Stats API, which has no versions.
    */
   kind: 'web' | 'stats';
   /** A page that loads the app */
   page: string;
   /** The app's main bundle among the page's scripts */
   bundle: RegExp;
}

/**
 * scores, schedule, standings, gamecenter, players, draft and Edge are
 * all one app (wsr.nhle.com); nhl.com/stats is another (dcs.nhl.com).
 */
export const APPS: App[] = [
   {
      kind: 'web',
      page: 'https://www.nhl.com/scores',
      bundle: /\/static\/js\/main\.bundle\.js/,
   },
   {
      kind: 'stats',
      page: 'https://www.nhl.com/stats/',
      bundle: /\/stats\/static\/js\/client\.bundle\.js/,
   },
];

/** Per API, each template and the bundle files it was found in */
export type Found = Map<Api, Map<Template, Set<string>>>;

export interface AppScan {
   app: App;
   bundleUrl: string;
   /** Lazy chunks listed by the runtime / fetched */
   chunks: { listed: number; fetched: number };
   found: Found;
}

async function get(url: string): Promise<Response> {
   return fetch(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(30_000),
   });
}

async function text(url: string): Promise<string> {
   const response = await get(url);
   if (!response.ok) throw new Error(`${response.status} from ${url}`);
   return response.text();
}

/**
 * Fetch a bundle file, or the same path on the page's own host:
 * nhl.com/stats/static serves the same files as dcs.nhl.com/stats/static,
 * which some networks don't allow.
 */
async function bundleText(url: string, page: string): Promise<string> {
   try {
      return await text(url);
   } catch (error) {
      const mirror = new URL(new URL(url).pathname, page).href;
      if (mirror === url) throw error;
      return text(mirror);
   }
}

function add(
   found: Found,
   kind: App['kind'],
   extracted: Extracted[],
   file: string,
) {
   for (const { path, version } of extracted) {
      const api: Api = kind === 'stats' ? 'stats' : (version ?? 'v1');
      const paths = found.get(api) ?? new Map<Template, Set<string>>();
      found.set(api, paths);
      paths.set(path, (paths.get(path) ?? new Set<string>()).add(file));
   }
}

/** How many templates a scan found, over all its APIs */
export function templateCount(found: Found): number {
   let n = 0;
   for (const paths of found.values()) n += paths.size;
   return n;
}

/** Load an app's page, its main bundle and every lazy chunk */
export async function scanApp(app: App): Promise<AppScan> {
   const html = await text(app.page);
   const src = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)]
      .map((m) => new URL((m[1] ?? '').replace(/&amp;/g, '&'), app.page))
      .find((url) => app.bundle.test(url.pathname));
   if (!src) {
      throw new Error(`no script matching ${app.bundle} on ${app.page}`);
   }

   const main = await bundleText(src.href, app.page);
   const found: Found = new Map();
   add(found, app.kind, extractTemplates(main), 'main');

   // Chunks load from webpack's publicPath, the folder above the main
   // bundle's (main at /static/js/main.bundle.js, chunks at /static/js/…)
   const chunks = chunkFiles(main);
   const publicPath = new URL('../', src);
   let fetched = 0;
   const queue = [...chunks];
   const worker = async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
         const source = await bundleText(
            new URL(c.file, publicPath).href,
            app.page,
         );
         add(found, app.kind, extractTemplates(source), c.name);
         fetched++;
      }
   };
   await Promise.all(Array.from({ length: 6 }, worker));

   return {
      app,
      bundleUrl: src.href,
      chunks: { listed: chunks.length, fetched },
      found,
   };
}

/** Where the APIs served (or would serve) a machine-readable spec */
export const SPEC_URLS = [
   'https://api-web.nhle.com/application.wadl',
   'https://api-web.nhle.com/v1/application.wadl',
   'https://api-web.nhle.com/model/v1/openapi.json',
   'https://api-web.nhle.com/v1/openapi.json',
   'https://api-web.nhle.com/v2/application.wadl',
   'https://api-web.nhle.com/v2/openapi.json',
   'https://api.nhle.com/stats/rest/application.wadl',
   'https://api.nhle.com/stats/rest/en/application.wadl',
   'https://api.nhle.com/stats/rest/openapi.json',
];

export interface Spec {
   url: string;
   /** Resource paths listed by a WADL, when the document is one */
   paths: string[];
}

/**
 * Every resource path in a WADL document, nested `<resource>` paths
 * joined: `<resource path="v1"><resource path="score/{date}">` →
 * `v1/score/{date}`.
 */
export function wadlPaths(xml: string): string[] {
   const paths: string[] = [];
   const stack: string[] = [];
   for (const m of xml.matchAll(
      /<(\/?)(?:\w+:)?resource\b([^>]*?)(\/?)>/g,
   )) {
      const [, closing, attrs = '', selfClosing] = m;
      if (closing) {
         stack.pop();
         continue;
      }
      const path = (attrs.match(/\bpath="([^"]*)"/)?.[1] ?? '').replace(
         /^\/+|\/+$/g,
         '',
      );
      const full = [...stack, path].filter(Boolean).join('/');
      if (full) paths.push(full);
      if (!selfClosing) stack.push(path);
   }
   return [...new Set(paths)];
}

/** Spec documents that answer today */
export async function probeSpecs(): Promise<Spec[]> {
   const specs: Spec[] = [];
   for (const url of SPEC_URLS) {
      const response = await get(url).catch(() => undefined);
      if (!response?.ok) continue;
      const body = await response.text();
      // Some hosts answer unknown paths with an HTML page and a 200
      if (!/<application\b|"openapi"|"swagger"/.test(body)) continue;
      specs.push({
         url,
         paths: url.endsWith('.wadl') ? wadlPaths(body) : [],
      });
   }
   return specs;
}

export type ReportEntity = 'skater' | 'goalie' | 'team';

const CONFIG_KEYS: Record<ReportEntity, string> = {
   skater: 'playerReportData',
   goalie: 'goalieReportData',
   team: 'teamReportData',
};

const UNIONS: Record<ReportEntity, string> = {
   skater: 'SkaterReport',
   goalie: 'GoalieReport',
   team: 'TeamReport',
};

/**
 * The report names each union in src/api/edge-stats/types.ts declares.
 * Read from the source, since the unions are types only.
 */
export function declaredReports(
   source = readFileSync(
      join(import.meta.dir, '../../src/api/edge-stats/types.ts'),
      'utf8',
   ),
): Record<ReportEntity, Set<string>> {
   const out = {} as Record<ReportEntity, Set<string>>;
   for (const [entity, union] of Object.entries(UNIONS)) {
      const body = source.match(
         new RegExp(`export type ${union} =([^;]*);`),
      )?.[1];
      if (!body)
         throw new Error(`no ${union} union in edge-stats/types.ts`);
      out[entity as ReportEntity] = new Set(
         [...body.matchAll(/'([^']+)'/g)].map((m) => m[1] as string),
      );
   }
   return out;
}

/** A non-null, non-array object */
export function isRecord(value: unknown): value is Record<string, unknown> {
   return (
      typeof value === 'object' && value !== null && !Array.isArray(value)
   );
}

/**
 * The Stats API's `/config`, checked only as far as every consumer needs:
 * a JSON object. Each reader below checks the part of it that it reads, so
 * a reshaped `/config` fails with a message naming what moved instead of
 * a `TypeError` on `undefined`.
 */
export function parseStatsConfig(json: unknown): Record<string, unknown> {
   if (!isRecord(json)) throw new Error('/config is not a JSON object');
   return json;
}

/** Fetch and check `/config` */
export async function fetchStatsConfig(): Promise<Record<string, unknown>> {
   return parseStatsConfig(
      JSON.parse(await text('https://api.nhle.com/stats/rest/en/config')),
   );
}

/** The `{report: {mode: {...}}}` object of one entity in `/config` */
function configEntity(
   config: Record<string, unknown>,
   entity: ReportEntity,
): Record<string, unknown> {
   const key = CONFIG_KEYS[entity];
   const reports = config[key];
   if (!isRecord(reports)) throw new Error(`/config has no ${key} object`);
   return reports;
}

/** The report names `/config` lists, per entity */
export function reportsFromConfig(
   config: Record<string, unknown>,
): Record<ReportEntity, string[]> {
   const out = {} as Record<ReportEntity, string[]>;
   for (const entity of Object.keys(CONFIG_KEYS) as ReportEntity[]) {
      out[entity] = Object.keys(configEntity(config, entity));
   }
   return out;
}

/** The report names `/config` lists, per entity */
export async function configReports(): Promise<
   Record<ReportEntity, string[]>
> {
   return reportsFromConfig(await fetchStatsConfig());
}

/**
 * The `resultFilters` (columns `factCayenneExp` filters on) of every
 * report in a `/config`, keyed `{skater|goalie|team}/{report}`. A report's
 * modes (`{mode: {resultFilters}}`) are merged and the fields sorted.
 */
export function resultFiltersFromConfig(
   config: Record<string, unknown>,
): Record<string, string[]> {
   const out: Record<string, string[]> = {};
   for (const entity of Object.keys(CONFIG_KEYS) as ReportEntity[]) {
      for (const [report, modes] of Object.entries(
         configEntity(config, entity),
      )) {
         const where = `/config ${CONFIG_KEYS[entity]}.${report}`;
         if (!isRecord(modes)) throw new Error(`${where} is not an object`);
         const fields = new Set<string>();
         for (const [mode, body] of Object.entries(modes)) {
            if (!isRecord(body)) {
               throw new Error(`${where}.${mode} is not an object`);
            }
            const filters = body.resultFilters;
            if (filters === undefined) continue;
            if (
               !Array.isArray(filters) ||
               !filters.every((f) => typeof f === 'string')
            ) {
               throw new Error(
                  `${where}.${mode}.resultFilters is not a list of strings`,
               );
            }
            for (const field of filters) fields.add(field);
         }
         out[`${entity}/${report}`] = [...fields].sort();
      }
   }
   return out;
}

/**
 * The `resultFilters` of every report `/config` lists, keyed
 * `{skater|goalie|team}/{report}`
 */
export async function configResultFilters(): Promise<
   Record<string, string[]>
> {
   return resultFiltersFromConfig(await fetchStatsConfig());
}
