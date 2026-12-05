/**
 * ADR-204 (S74): the cast census's fixed lists — one per archetype and format family, the ramp list and the
 * counted-size list among them — each with four fixed opponents from its own format. Changing this set changes every
 * comparison, so it changes only by a ruling (agreed with Chris on 2026-12-03: the implementer's sixteen, and Reaper Clio and Bant Silt at his word).
 */
export const CENSUS_LISTS: { format: string; key: string; why: string; vs: string[] }[] = [
  { format: "open", key: "marducontrol", why: "control with a recursion engine", vs: ["emeraldsnakes", "rabble", "pinnacle", "writ"] },
  { format: "open", key: "emeraldsnakes", why: "snake midrange, Manaba and the Cobra", vs: ["marducontrol", "rabble", "pinnacle", "writ"] },
  { format: "open", key: "rabble", why: "mono-red aggro", vs: ["marducontrol", "emeraldsnakes", "wurmspeaker", "writ"] },
  { format: "open", key: "pinnacle", why: "Valakut ramp", vs: ["marducontrol", "emeraldsnakes", "rabble", "writ"] },
  { format: "open", key: "wurmspeaker", why: "the ramp list (land searches, the Gaean Wurm)", vs: ["marducontrol", "emeraldsnakes", "rabble", "muster"] },
  { format: "open", key: "earthrise", why: "five-colour control", vs: ["marducontrol", "emeraldsnakes", "rabble", "pinnacle"] },
  { format: "open", key: "writ", why: "blue-black control, counters", vs: ["marducontrol", "emeraldsnakes", "rabble", "pinnacle"] },
  { format: "open", key: "pall", why: "combo", vs: ["marducontrol", "emeraldsnakes", "rabble", "writ"] },
  { format: "open", key: "reaperclio", why: "Clio, Mystic Snake and the Reaper (Chris, 2026-12-03)", vs: ["marducontrol", "emeraldsnakes", "rabble", "pinnacle"] },
  { format: "open", key: "levy", why: "landfall and Evolving Wilds — the proof needs a list that plays the Wilds (added after the first run, S74)", vs: ["marducontrol", "emeraldsnakes", "rabble", "muster"] },
  { format: "peasant", key: "elder", why: "the counted-size list (Dungrove Elder, Auras)", vs: ["wskies", "br", "mbc", "rabble"] },
  { format: "peasant", key: "wskies", why: "lifegain fliers", vs: ["elder", "br", "mbc", "rabble"] },
  { format: "peasant", key: "mbc", why: "removal midrange", vs: ["elder", "wskies", "br", "rabble"] },
  { format: "nothing-dear", key: "minefield", why: "a land deck", vs: ["emeraldsnakes", "marducontrol", "muster", "rabble"] },
  { format: "bodies", key: "stampede", why: "green-red stompy", vs: ["emeraldsnakes", "marducontrol", "reaperclio", "muster"] },
  { format: "bant", key: "sower", why: "three-colour midrange", vs: ["skies", "locks", "sourworms", "countersnake"] },
  { format: "bant", key: "silt", why: "Chris's mill walls: Silt Spirit, Whelkin (Chris, 2026-12-03)", vs: ["sower", "skies", "locks", "sourworms"] },
  { format: "jeskai", key: "sweepers", why: "sweeper control", vs: ["locks", "muster", "kiln", "watch"] },
  { format: "sultai", key: "mill", why: "mill", vs: ["reeve", "depths", "auras", "wurmspeaker"] },
];
