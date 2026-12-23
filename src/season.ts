// The settings keep an index into SEASONS, so new ones go at the end. The first
// SEASONS_DRAWN can be chosen; the menu greys out the rest until they are drawn.
// Today's date follows the calendar of the northern hemisphere; until winter
// and spring are drawn, winter's months show autumn and spring's summer.
export const SEASONS = ['Summer', 'Autumn', 'Today’s date', 'Winter', 'Spring'];
export const SEASONS_DRAWN = 3;
export const SEASON_MENU = [4, 0, 1, 3, 2]; // in the order of the year, then today's date

// The next season drawn, for the Y key.
export const nextSeason = (season: number) => {
  const drawn = SEASON_MENU.filter((i) => i < SEASONS_DRAWN);
  return drawn[(drawn.indexOf(season) + 1) % drawn.length];
};

// How far autumn has come under setting `season`, 0 (summer) to 1 (the leaves
// have turned). By the date, the first trees turn in the middle of September
// and the last, the oaks, by early November; it is over by the middle of March.
export function autumnIn(season: number, date = new Date()): number {
  if (season < 2) return season;
  const day = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86_400_000;
  const t = day < 180 ? (75 - day) / 15 : (day - 258) / 50; // 1 March to 16 March; 16 September to 5 November
  return Math.min(Math.max(t, 0), 1);
}
