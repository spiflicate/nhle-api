/**
 * Faceoff figures shared by the faceoff summary (FS) and faceoff comparison
 * (FC) reports: the printed `won-total / percent` cells, the zone split and
 * the arithmetic used to cross-check them.
 */
import { ParseError } from '#/errors/index.ts';
import { consistent, inconsistent } from './warnings.ts';

/**
 * Faceoffs won, lost and taken. `lost` is derived: `total - won`, or 0 when
 * the report prints more won than taken (with a warning). A blank cell in the
 * report is all zeros.
 */
export interface FaceoffRecord {
   won: number;
   lost: number;
   total: number;
}

/** By zone, from the team's own point of view (a faceoff won in the offensive zone is in `offensive`). */
export interface FaceoffZones {
   offensive: FaceoffRecord;
   defensive: FaceoffRecord;
   neutral: FaceoffRecord;
   total: FaceoffRecord;
}

const ZONES = ['offensive', 'defensive', 'neutral', 'total'] as const;

const none = (): FaceoffRecord => ({ won: 0, lost: 0, total: 0 });

/** Warns about more faceoffs won than taken, or else a percentage that doesn't match. */
export function checkFaceoffs(
   won: number,
   total: number,
   percent: number,
   where: string,
): void {
   if (won > total)
      inconsistent(`More won than taken: ${won}-${total} in ${where}`);
   else
      consistent(
         percent === (total ? Math.round((100 * won) / total) : 0),
         `Percentage ${percent}% doesn't match ${won}-${total} in ${where}`,
      );
}

/**
 * A printed faceoff cell, blank for none. `format` captures won, total and
 * percent (FS prints `9-19/47%`, FC `9-19 / 47%`). More won than taken, or a
 * percentage that doesn't match the counts, is a warning.
 */
export function faceoffRecord(
   text: string | undefined,
   format: RegExp,
   where: string,
): FaceoffRecord {
   if (text === '') return none();
   const match = format.exec(text ?? '');
   const won = Number(match?.[1]);
   const total = Number(match?.[2]);
   const percent = Number(match?.[3]);
   if (!match)
      throw new ParseError(`Invalid faceoff figure "${text}" in ${where}`);
   checkFaceoffs(won, total, percent, where);
   return { won, lost: Math.max(0, total - won), total };
}

/** The four printed cells Off., Def., Neu. and TOT; the zones must add up to TOT. */
export function faceoffZones(
   texts: readonly (string | undefined)[],
   format: RegExp,
   where: string,
): FaceoffZones {
   if (texts.length !== 4)
      throw new ParseError(`Unreadable faceoff cells in ${where}`);
   const [off, def, neu, tot] = texts;
   const offensive = faceoffRecord(off, format, where);
   const defensive = faceoffRecord(def, format, where);
   const neutral = faceoffRecord(neu, format, where);
   const total = faceoffRecord(tot, format, where);
   consistent(
      sameFaceoffs(total, addFaceoffs([offensive, defensive, neutral])),
      `Zones don't add up to the total in ${where}`,
   );
   return { offensive, defensive, neutral, total };
}

export function addFaceoffs(
   records: readonly FaceoffRecord[],
): FaceoffRecord {
   return records.reduce(
      (sum, r) => ({
         won: sum.won + r.won,
         lost: sum.lost + r.lost,
         total: sum.total + r.total,
      }),
      none(),
   );
}

/** Compares the printed figures; `lost` is derived from them. */
export function sameFaceoffs(a: FaceoffRecord, b: FaceoffRecord): boolean {
   return a.won === b.won && a.total === b.total;
}

/** Zone by zone. */
export function addZones(list: readonly FaceoffZones[]): FaceoffZones {
   const sum = (zone: (typeof ZONES)[number]): FaceoffRecord =>
      addFaceoffs(list.map((zones) => zones[zone]));
   return {
      offensive: sum('offensive'),
      defensive: sum('defensive'),
      neutral: sum('neutral'),
      total: sum('total'),
   };
}

export function sameZones(a: FaceoffZones, b: FaceoffZones): boolean {
   return ZONES.every((zone) => sameFaceoffs(a[zone], b[zone]));
}

/** The same faceoffs seen from the opponent: won and lost swap, offensive and defensive swap. */
export function mirrorZones(zones: FaceoffZones): FaceoffZones {
   const flip = (r: FaceoffRecord): FaceoffRecord => ({
      won: r.lost,
      lost: r.won,
      total: r.total,
   });
   return {
      offensive: flip(zones.defensive),
      defensive: flip(zones.offensive),
      neutral: flip(zones.neutral),
      total: flip(zones.total),
   };
}
