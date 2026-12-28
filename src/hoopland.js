const TEAMS = [
  ["atlanta-hawks", "Atlanta Hawks", ["atlanta hawks", "hawks"], "atl"],
  ["boston-celtics", "Boston Celtics", ["boston celtics", "celtics"], "bos"],
  ["chicago-bulls", "Chicago Bulls", ["chicago bulls", "bulls"], "chi"],
  ["cleveland-cavaliers", "Cleveland Cavaliers", ["cleveland cavaliers", "cavaliers"], "cle"],
  ["dallas-mavericks", "Dallas Mavericks", ["dallas mavericks", "mavericks"], "dal"],
  ["denver-nuggets", "Denver Nuggets", ["denver nuggets", "nuggets"], "den"],
  ["golden-state-warriors", "Golden State Warriors", ["golden state warriors", "warriors"], "gs"],
  ["houston-rockets", "Houston Rockets", ["houston rockets", "rockets"], "hou"],
  ["indiana-pacers", "Indiana Pacers", ["indiana pacers", "pacers"], "ind"],
  ["los-angeles-lakers", "Los Angeles Lakers", ["los angeles lakers", "lakers"], "lal"],
  ["miami-heat", "Miami Heat", ["miami heat", "heat"], "mia"],
  ["minnesota-timberwolves", "Minnesota Timberwolves", ["minnesota timberwolves", "timberwolves"], "min"],
  ["new-york-knicks", "New York Knicks", ["new york knicks", "knicks"], "ny"],
  ["orlando-magic", "Orlando Magic", ["orlando magic", "magic"], "orl"],
  ["philadelphia-76ers", "Philadelphia 76ers", ["philadelphia 76ers", "76ers", "sixers"], "phi"],
  ["phoenix-suns", "Phoenix Suns", ["phoenix suns", "suns"], "phx"]
];

const normalize = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const franchiseByName = new Map();
for (const [id, name, aliases] of TEAMS) {
  franchiseByName.set(normalize(name), { id, name });
  for (const alias of aliases) franchiseByName.set(normalize(alias), { id, name });
}

function number(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function firstNumber(object, keys) {
  for (const key of keys) {
    const value = number(object?.[key]);
    if (value !== null) return value;
  }
  return null;
}

function firstValue(object, keys) {
  for (const key of keys) {
    const value = object?.[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
}

function teamNameFrom(value) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (!value || typeof value !== "object") return "";
  const full = firstValue(value, ["fullName", "teamName", "displayName", "name"]);
  const city = firstValue(value, ["city", "location", "market"]);
  if (city && full && normalize(full).indexOf(normalize(city)) !== 0) return city + " " + full;
  return String(full || city || "");
}

function makeTeamMaps(root) {
  const byExternal = new Map();
  const mapped = [];
  for (const team of Array.isArray(root?.teams) ? root.teams : []) {
    const name = teamNameFrom(team);
    const canonical = franchiseByName.get(normalize(name));
    if (!canonical) continue;
    mapped.push({ source: team, id: canonical.id, name: canonical.name });
    for (const key of ["id", "tid", "teamId", "teamID"]) {
      if (team?.[key] !== undefined && team?.[key] !== null) byExternal.set(String(team[key]), canonical.id);
    }
    byExternal.set(normalize(name), canonical.id);
  }
  const unique = new Map(mapped.map((team) => [team.id, team]));
  return { byExternal, teams: [...unique.values()] };
}

function resolveTeam(value, maps) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    const name = teamNameFrom(value);
    const named = franchiseByName.get(normalize(name));
    if (named) return named.id;
    for (const key of ["tid", "teamId", "teamID", "id"]) {
      if (value[key] !== undefined && maps.byExternal.has(String(value[key]))) return maps.byExternal.get(String(value[key]));
    }
    return null;
  }
  const text = String(value);
  if (maps.byExternal.has(text)) return maps.byExternal.get(text);
  if (maps.byExternal.has(normalize(text))) return maps.byExternal.get(normalize(text));
  const named = franchiseByName.get(normalize(text));
  return named?.id || null;
}

function scorePair(object) {
  const home = firstNumber(object, ["homeScore", "home_score", "homePts", "homePoints", "scoreHome", "ptsHome", "homeTotal", "hScore", "team1Score", "score1"]);
  const away = firstNumber(object, ["awayScore", "away_score", "awayPts", "awayPoints", "scoreAway", "ptsAway", "awayTotal", "aScore", "team2Score", "score2"]);
  if (home !== null && away !== null) return [home, away];

  for (const key of ["scores", "score", "finalScore", "result", "points"]) {
    const value = object?.[key];
    if (Array.isArray(value) && value.length >= 2) {
      const a = number(value[0]);
      const b = number(value[1]);
      if (a !== null && b !== null) return [a, b];
    }
    if (value && typeof value === "object") {
      const a = firstNumber(value, ["home", "homeScore", "h", "team1"]);
      const b = firstNumber(value, ["away", "awayScore", "a", "team2"]);
      if (a !== null && b !== null) return [a, b];
    }
  }
  return null;
}

function gameTeams(object, maps) {
  const pairs = [
    ["homeTeam", "awayTeam"], ["home", "away"],
    ["homeTeamId", "awayTeamId"], ["homeTid", "awayTid"],
    ["home_tid", "away_tid"], ["hTid", "aTid"],
    ["team1Id", "team2Id"], ["tid1", "tid2"], ["teamAId", "teamBId"],
    ["team1", "team2"], ["teamA", "teamB"]
  ];
  for (const [homeKey, awayKey] of pairs) {
    if (object?.[homeKey] !== undefined && object?.[awayKey] !== undefined) {
      const home = resolveTeam(object[homeKey], maps);
      const away = resolveTeam(object[awayKey], maps);
      if (home && away && home !== away) return [home, away];
    }
  }
  if (Array.isArray(object?.teams) && object.teams.length >= 2) {
    const home = resolveTeam(object.teams[0], maps);
    const away = resolveTeam(object.teams[1], maps);
    if (home && away && home !== away) return [home, away];
  }
  return null;
}

function playerStatObject(player) {
  const source = player?.stats && typeof player.stats === "object" ? { ...player, ...player.stats } : player;
  const value = (keys) => firstNumber(source, keys) ?? 0;
  const name = [source?.fn, source?.ln].filter(Boolean).join(" ").trim() ||
    String(firstValue(source, ["displayName", "fullName", "name", "playerName"]) || "").trim();
  if (!name) return null;
  const points = value(["PTS", "pts", "points", "score"]);
  const rebounds = firstNumber(source, ["REB", "reb", "rebounds", "TREB", "trb", "totalRebounds"]) ??
    ((firstNumber(source, ["OREB", "ORE", "orb", "offensiveRebounds"]) ?? 0) +
     (firstNumber(source, ["DREB", "DRE", "drb", "defensiveRebounds"]) ?? 0));
  const assists = value(["AST", "ast", "assists"]);
  const steals = value(["STL", "stl", "steals"]);
  const blocks = value(["BLK", "blk", "blocks"]);
  const turnovers = value(["TO", "TOV", "to", "tov", "turnovers"]);
  const fgm = value(["FGM", "fgm", "fieldGoalsMade"]);
  const fga = value(["FGA", "fga", "fieldGoalsAttempted"]);
  const tpm = value(["TPM", "3PM", "tpm", "threePointersMade"]);
  const tpa = value(["TPA", "3PA", "tpa", "threePointersAttempted"]);
  const ftm = value(["FTM", "ftm", "freeThrowsMade"]);
  const fta = value(["FTA", "fta", "freeThrowsAttempted"]);
  const rawMinutes = firstValue(source, ["MIN", "min", "minutes", "MINUTES"]);
  const minuteParts = typeof rawMinutes === "string" && rawMinutes.includes(":")
    ? rawMinutes.split(":").map((part) => Number(part))
    : [];
  const minutes = minuteParts.length === 2 && minuteParts.every(Number.isFinite)
    ? Math.max(0, minuteParts[0] + minuteParts[1] / 60)
    : number(rawMinutes) ?? 0;
  const categories = [points, rebounds, assists, steals, blocks];
  const doubleDouble = categories.filter((v) => v >= 10).length >= 2 ? 1 : 0;
  const tripleDouble = categories.filter((v) => v >= 10).length >= 3 ? 1 : 0;
  const hasStats = ["PTS", "pts", "points", "AST", "ast", "REB", "reb", "STL", "stl", "BLK", "blk", "FGM", "fgm", "OREB", "ORE", "DREB", "DRE", "MIN", "min"].some((key) => source?.[key] !== undefined) ||
    (source?.stats && typeof source.stats === "object");
  if (!hasStats) return null;

  const sourceId = firstValue(source, ["pid", "playerId", "playerID", "id"]);
  return {
    playerId: sourceId !== null ? String(sourceId) : null,
    name,
    minutes, points, rebounds, assists, steals, blocks, turnovers,
    fgm, fga, tpm, tpa, ftm, fta, doubleDouble, tripleDouble
  };
}

function statsForGame(object, homeId, awayId, maps) {
  const rows = [];
  const seen = new Set();
  const pushPlayers = (players, teamId) => {
    if (!Array.isArray(players) || !teamId) return;
    for (const player of players) {
      const parsed = playerStatObject(player);
      if (!parsed) continue;
      const playerId = parsed.playerId || teamId + ":" + normalize(parsed.name);
      const key = teamId + ":" + playerId;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ ...parsed, playerId, teamId });
    }
  };

  for (const [teamKey, fallbackId] of [["homeTeam", homeId], ["home", homeId], ["team1", homeId], ["awayTeam", awayId], ["away", awayId], ["team2", awayId]]) {
    const team = object?.[teamKey];
    if (!team || typeof team !== "object") continue;
    const teamId = resolveTeam(team, maps) || fallbackId;
    pushPlayers(team.players, teamId);
    pushPlayers(team.playerStats, teamId);
    pushPlayers(team.rosterStats, teamId);
    pushPlayers(team.boxScore?.players, teamId);
    pushPlayers(team.stats?.players, teamId);
  }
  if (Array.isArray(object?.teams) && object.teams.length >= 2) {
    for (const team of object.teams.slice(0, 2)) {
      const teamId = resolveTeam(team, maps);
      pushPlayers(team.players, teamId);
      pushPlayers(team.playerStats, teamId);
      pushPlayers(team.boxScore?.players, teamId);
      pushPlayers(team.stats?.players, teamId);
    }
  }
  for (const key of ["players", "playerStats", "boxScorePlayers"]) {
    if (!Array.isArray(object?.[key])) continue;
    for (const player of object[key]) {
      const teamId = resolveTeam(firstValue(player, ["teamId", "tid", "team", "teamName"]), maps) ||
        (player?.home === true ? homeId : player?.away === true ? awayId : null);
      const parsed = playerStatObject(player);
      if (!parsed || !teamId) continue;
      const playerId = parsed.playerId || teamId + ":" + normalize(parsed.name);
      const rowKey = teamId + ":" + playerId;
      if (!seen.has(rowKey)) {
        seen.add(rowKey);
        rows.push({ ...parsed, playerId, teamId });
      }
    }
  }
  return rows;
}

function gameDay(object, fallback) {
  const found = firstNumber(object, ["gameDay", "day", "scheduleDay", "round", "week", "dayNumber"]);
  return found !== null && found >= 1 ? Math.floor(found) : fallback;
}

function extractGame(object, maps, fallbackDay, sourceFile) {
  if (!object || typeof object !== "object" || Array.isArray(object)) return null;
  const teams = gameTeams(object, maps);
  const scores = scorePair(object);
  if (!teams) return null;
  const [homeScore, awayScore] = scores || [null, null];
  if (scores && (homeScore < 0 || awayScore < 0 || !Number.isInteger(homeScore) || !Number.isInteger(awayScore))) return null;
  const day = gameDay(object, fallbackDay);
  if (!day) return null;
  const sourceId = firstValue(object, ["gid", "gameId", "gameID", "id", "uuid"]);
  const dateValue = firstValue(object, ["date", "gameDate", "playedAt", "timestamp"]);
  const date = typeof dateValue === "string" || typeof dateValue === "number" ? String(dateValue) : null;
  return {
    sourceId: sourceId === null ? null : String(sourceId),
    day,
    date,
    homeTeamId: teams[0],
    awayTeamId: teams[1],
    homeScore,
    awayScore,
    status: scores ? "final" : "scheduled",
    stats: scores ? statsForGame(object, teams[0], teams[1], maps) : [],
    sourceFile
  };
}

function walkObjects(value, visit, depth = 0, count = { n: 0 }) {
  if (!value || typeof value !== "object" || depth > 30 || count.n > 120000) return;
  count.n++;
  if (!Array.isArray(value)) visit(value);
  if (Array.isArray(value)) {
    for (const child of value) walkObjects(child, visit, depth + 1, count);
  } else {
    for (const child of Object.values(value)) walkObjects(child, visit, depth + 1, count);
  }
}

function rosterFromTeams(teams) {
  const players = [];
  for (const mapped of teams) {
    for (const player of Array.isArray(mapped.source?.roster) ? mapped.source.roster : []) {
      const stats = playerStatObject(player);
      const name = stats?.name || [player?.fn, player?.ln].filter(Boolean).join(" ").trim();
      if (!name) continue;
      const externalId = firstValue(player, ["pid", "id", "playerId"]);
      players.push({
        id: String(externalId ?? normalize(name) + ":" + mapped.id),
        teamId: mapped.id,
        name,
        firstName: player?.fn || null,
        lastName: player?.ln || null,
        position: player?.pos !== undefined ? String(player.pos) : null,
        jerseyNumber: firstValue(player, ["number", "jersey", "jerseyNumber"]) !== null
          ? String(firstValue(player, ["number", "jersey", "jerseyNumber"])) : null
      });
    }
  }
  return players;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function readU16(view, offset) { return view.getUint16(offset, true); }
function readU32(view, offset) { return view.getUint32(offset, true); }

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== "function") throw new Error("This runtime cannot unpack ZIP files. Upload the PRO_LEAGUE_SAVE_FILE JSON directly.");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzipSelectedFiles(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minimum = Math.max(0, bytes.length - 65557);
  let end = -1;
  for (let i = bytes.length - 22; i >= minimum; i--) {
    if (readU32(view, i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("The ZIP archive directory is missing or invalid.");
  const entries = readU16(view, end + 10);
  const centralOffset = readU32(view, end + 16);
  const decoder = new TextDecoder();
  const chosen = [];
  let cursor = centralOffset;
  let expandedTotal = 0;

  for (let index = 0; index < entries; index++) {
    if (cursor + 46 > bytes.length || readU32(view, cursor) !== 0x02014b50) {
      throw new Error("The ZIP archive contains an invalid directory entry.");
    }
    const flags = readU16(view, cursor + 8);
    const method = readU16(view, cursor + 10);
    const compressedSize = readU32(view, cursor + 20);
    const uncompressedSize = readU32(view, cursor + 24);
    const nameLength = readU16(view, cursor + 28);
    const extraLength = readU16(view, cursor + 30);
    const commentLength = readU16(view, cursor + 32);
    const localOffset = readU32(view, cursor + 42);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength)).replace(/\\/g, "/");
    cursor += 46 + nameLength + extraLength + commentLength;
    const lower = name.toLowerCase();
    const isProSave = lower.endsWith("pro_league_save_file") && !lower.includes("backup saves/");
    const isProGame = (lower.includes("/box scores/pro/") || lower.includes("/historic games/pro/") ||
      lower.startsWith("box scores/pro/") || lower.startsWith("historic games/pro/")) &&
      (lower.endsWith(".json") || !lower.split("/").pop().includes("."));
    if (!isProSave && !isProGame) continue;
    if (flags & 1) throw new Error("Encrypted ZIP entries are not supported.");
    if (compressedSize > 15 * 1024 * 1024 || uncompressedSize > 25 * 1024 * 1024) {
      throw new Error("A selected file inside the ZIP is too large.");
    }
    if (localOffset + 30 > bytes.length || readU32(view, localOffset) !== 0x04034b50) {
      throw new Error("A ZIP file entry has an invalid local header.");
    }
    const localName = readU16(view, localOffset + 26);
    const localExtra = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    const compressed = bytes.slice(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = compressed;
    else if (method === 8) data = await inflateRaw(compressed);
    else throw new Error("ZIP compression method is not supported for " + name);
    if (data.length !== uncompressedSize) throw new Error("ZIP entry size check failed for " + name);
    expandedTotal += data.length;
    if (expandedTotal > 50 * 1024 * 1024) throw new Error("The expanded save slot is too large to process.");
    chosen.push({ name, text: decoder.decode(data) });
  }
  return chosen;
}

function findSeasonDay(root, games) {
  const season = root?.season || {};
  const direct = firstNumber(season, ["currentDay", "gameDay", "day", "scheduleDay", "currentGameDay"]);
  if (direct !== null && direct >= 0) return Math.floor(direct);
  return games.filter((game) => game.status === "final").reduce((max, game) => Math.max(max, game.day), 0);
}

export async function parseHoopLandUpload(bytes, filename) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (bytes.byteLength < 2 || bytes.byteLength > 25 * 1024 * 1024) {
    throw new Error("The upload must be a file between 2 bytes and 25 MB.");
  }
  const fileHash = await sha256Hex(bytes);
  let saveText = "";
  let supplementalFiles = [];
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) {
    const entries = await unzipSelectedFiles(bytes);
    const save = entries.find((entry) => entry.name.toLowerCase().endsWith("pro_league_save_file"));
    if (!save) throw new Error("This ZIP does not contain a Pro League save file.");
    saveText = save.text;
    supplementalFiles = entries.filter((entry) => entry !== save);
  } else {
    saveText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  let root;
  try { root = JSON.parse(saveText); }
  catch { throw new Error("The selected file is not valid Hoop Land JSON. Use the PRO_LEAGUE_SAVE_FILE or a save-slot ZIP."); }
  if (!root || typeof root !== "object" || Array.isArray(root)) {
    throw new Error("The Hoop Land save must contain a JSON object.");
  }

  if (root.leagueType !== 0) throw new Error("Wrong league type. ABL imports must use the Pro League save file.");
  if (root.meta?.dataType !== 6 || root.season?.mode !== 1) {
    throw new Error("Wrong save mode. The importer expects a Hoop Land Commissioner Mode save.");
  }

  const maps = makeTeamMaps(root);
  if (maps.teams.length !== 16) {
    throw new Error("The save does not match the 16 ABL franchises. " + maps.teams.length + " recognized; 16 required.");
  }
  const season = root.season || {};
  const leagueName = String(root.leagueName || root.shortName || "ABL").trim();
  const seasonYear = firstNumber(season, ["currentYear", "year", "seasonYear", "startYear"]);
  if (seasonYear === null) throw new Error("The season year could not be identified. The importer will not mix seasons without a reliable year.");
  const seasonKey = normalize(leagueName) + ":" + String(Math.floor(seasonYear));

  const candidates = [];
  if (Array.isArray(season.schedule)) {
    for (const item of season.schedule) {
      walkObjects(item, (object) => {
        const game = extractGame(object, maps, null, "season.schedule");
        if (game) candidates.push(game);
      });
    }
  }
  for (const file of supplementalFiles) {
    let data;
    try { data = JSON.parse(file.text); } catch { continue; }
    walkObjects(data, (object) => {
      const game = extractGame(object, maps, null, file.name);
      if (game) candidates.push(game);
    });
  }

  const deduped = new Map();
  for (const game of candidates) {
    const key = game.sourceId
      ? "source:" + game.sourceId
      : [game.day, game.homeTeamId, game.awayTeamId].join(":");
    const previous = deduped.get(key);
    if (!previous || (game.status === "final" && previous.status !== "final") || game.stats.length > previous.stats.length) deduped.set(key, game);
  }
  const games = [...deduped.values()];
  const day = findSeasonDay(root, games);
  if (!day || !games.some((game) => game.status === "final")) {
    throw new Error("The file is a valid Commissioner Mode save, but no completed game results could be read. Upload a save-slot ZIP that includes Pro box scores, or a save file whose schedule contains completed scores.");
  }

  for (const game of games) {
    if (game.status === "final" && game.day > day) throw new Error("A completed game is newer than the season day detected in the save. Nothing was published.");
    if (game.status === "scheduled" && game.day < 1) throw new Error("A scheduled game has no valid game day.");
  }

  return {
    fileHash,
    fileName: String(filename || "hoopland-save").slice(0, 180),
    leagueName,
    seasonYear: seasonYear === null ? null : Math.floor(seasonYear),
    seasonKey,
    day,
    teams: maps.teams.map((item) => ({ id: item.id, name: item.name, externalId: firstValue(item.source, ["tid", "id", "teamId"]) })),
    players: rosterFromTeams(maps.teams),
    games
  };
}

export { TEAMS };
