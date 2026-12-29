// The settings keep an index into SEASONS, so new ones go at the end. The menu
// greys out any not drawn yet (see seasonDrawn). Today's date follows the
// calendar of the northern hemisphere.
export const SEASONS = ['Summer', 'Autumn', 'Today’s date', 'Winter', 'Spring'];
export const AUTUMN = 1;
export const WINTER = 3;
export const SPRING = 4;
export const SEASON_MENU = [4, 0, 1, 3, 2]; // in the order of the year, then today's date

export const seasonDrawn = (season: number) => season in SEASONS;
export const SEASONS_DRAWN = SEASON_MENU.filter(seasonDrawn); // in the menu's order

// The next season drawn, for the Y key.
export const nextSeason = (season: number) => SEASONS_DRAWN[(SEASONS_DRAWN.indexOf(season) + 1) % SEASONS_DRAWN.length];

const dayOfYear = (date: Date) => (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86_400_000;
const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);

// How far autumn has come under setting `season`, 0 (summer) to 1 (the leaves
// have turned). By the date, the first trees turn in the middle of September
// and the last, the oaks, by early November; it goes as winter comes.
export function autumnIn(season: number, date = new Date()): number {
  if (season === SPRING || season === WINTER) return 0;
  if (season < 2) return season;
  return clamp01((dayOfYear(date) - 258) / 50) * (1 - winterIn(season, date)); // 16 September to 5 November
}

// How far winter is there under setting `season`, 0 to 1 (the broad-leaved
// trees bare, the land under snow, the lakes frozen). By the date, it comes
// from 25 November to 15 December and goes in the first half of March.
export function winterIn(season: number, date = new Date()): number {
  if (season === WINTER) return 1;
  if (season === SPRING || season < 2) return 0;
  const day = dayOfYear(date);
  return clamp01(day < 180 ? (75 - day) / 15 : (day - 328) / 20);
}

// How far spring is there under setting `season`, 0 (summer) to 1 (fresh
// leaves and blossom, as about the first of May). By the date, it comes as
// winter goes, in the first half of March, and turns to summer from 20 May,
// when the full spring is over, to the middle of June.
export function springIn(season: number, date = new Date()): number {
  if (season === SPRING) return 1;
  if (season < 2 || season === WINTER) return 0;
  const day = dayOfYear(date);
  return clamp01(Math.min((day - 60) / 15, (166 - day) / 27));
}
