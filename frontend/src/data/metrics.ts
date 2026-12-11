// Pro Engine-Familie die EINE Kennzahl, die als "persoenliche
// Bestleistung"/Highscore-Metrik zaehlt. Muss ein Feld aus dem
// jeweiligen player_state sein (siehe engine/families/*.ts).
export const PRIMARY_METRIC: Record<string, string> = {
  x01: "highestCheckout",
  checkout_range: "highestLevel",
  catch: "highestLevel",
  random_checkout: "successfulCheckouts",
  target_progression: "bestRun",
  accuracy_progression: "successfulTargets",
  jdc: "totalScore",
  grouping: "totalScore",
  random_segment: "hitTargets",
  doubles_drill: "bestProgress",
  checkout_block: "highestLevel",
  all_checkouts: "successfulCheckouts",
};
