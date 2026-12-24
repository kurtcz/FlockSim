// The settings keep an index into SEASONS, so new ones go at the end. The menu
// greys out those not drawn yet (see seasonDrawn). Today's date follows the
// calendar of the northern hemisphere; until winter is drawn, its months show
// autumn.
export const SEASONS = ['Summer', 'Autumn', 'Today’s date', 'Winter', 'Spring'];
const WINTER = 3;
const SPRING = 4;
export const SEASON_MENU = [4, 0, 1, 3, 2]; // in the order of the year, then today's date

export const seasonDrawn = (season: number) => season in SEASONS && season !== WINTER;
export const SEASONS_DRAWN = SEASON_MENU.filter(seasonDrawn); // in the menu's order

// The next season drawn, for the Y key.
export const nextSeason = (season: number) => SEASONS_DRAWN[(SEASONS_DRAWN.indexOf(season) + 1) % SEASONS_DRAWN.length];

const dayOfYear = (date: Date) => (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86_400_000;
const clamp01 = (t: number) => Math.min(Math.max(t, 0), 1);

// How far autumn has come under setting `season`, 0 (summer) to 1 (the leaves
// have turned). By the date, the first trees turn in the middle of September
// and the last, the oaks, by early November; it is over by the middle of March.
export function autumnIn(season: number, date = new Date()): number {
  if (season === SPRING) return 0;
  if (season < 2) return season;
  const day = dayOfYear(date);
  return clamp01(day < 180 ? (75 - day) / 15 : (day - 258) / 50); // 1 March to 16 March; 16 September to 5 November
}

// How far spring is there under setting `season`, 0 (summer) to 1 (fresh
// leaves and blossom, as about the first of May). By the date, it comes as
// autumn goes, in the first half of March, and turns to summer from 20 May,
// when the full spring is over, to the middle of June.
export function springIn(season: number, date = new Date()): number {
  if (season === SPRING) return 1;
  if (season < 2) return 0;
  const day = dayOfYear(date);
  return clamp01(Math.min((day - 60) / 15, (166 - day) / 27));
}
