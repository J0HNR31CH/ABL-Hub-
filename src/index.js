import { parseHoopLandUpload } from "./hoopland.js";
import { STATIC_PAGES } from "./static-pages.js";

const COOKIE_NAME = "__Host-abl_commissioner";
const SESSION_SECONDS = 8 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_LIMIT = 5;
const LOGIN_BLOCK_SECONDS = 15 * 60;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function responseHeaders(extra = {}) {
  return {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' https://a.espncdn.com data:; form-action 'self'; frame-ancestors 'none'",
    ...extra
  };
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: responseHeaders({ "Content-Type": "application/json; charset=utf-8", ...extra })
  });
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

async function secureEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length > 200 || right.length > 200) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right))
  ]);
  const aa = new Uint8Array(a);
  const bb = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < aa.length; i++) difference |= aa[i] ^ bb[i];
  return difference === 0;
}

async function createSession(secret) {
  const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({
    role: "commissioner",
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })));
  const signature = base64UrlEncode(await sign(payload, secret));
  return payload + "." + signature;
}

async function verifySession(token, secret) {
  if (!token || !secret || typeof token !== "string" || token.length > 1024) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC", key, base64UrlDecode(parts[1]), new TextEncoder().encode(parts[0])
    );
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    return payload.role === "commissioner" &&
      Number.isFinite(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function cookieValue(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

function loginPage(message = "") {
  const error = message ? '<p class="error" role="alert">' + message + "</p>" : "";
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>ABL Commissioner Login</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050505;color:#f4f4f4;font:16px Arial,sans-serif;padding:20px}
main{width:min(100%,410px);background:#111;border:1px solid #303030;padding:28px}
.brand{display:flex;align-items:center;gap:12px;font-weight:900;letter-spacing:1px}.brand img{width:48px;height:48px;object-fit:contain}
h1{font-size:25px;margin:24px 0 8px;text-transform:uppercase}p{color:#aaa;line-height:1.5}
label{display:block;margin:24px 0 8px;font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase}
input{width:100%;padding:14px;background:#080808;color:#fff;border:1px solid #555;font:inherit}
button{width:100%;margin-top:14px;padding:14px;background:#f1f1f1;border:0;color:#111;font-weight:900;letter-spacing:1px}
.error{color:#ffb5ad;background:#2a1212;border:1px solid #633;padding:10px;font-size:13px}
small{display:block;color:#777;margin-top:18px;line-height:1.5}
</style></head><body><main>
<div class="brand"><img src="/abl-logo.webp" alt="ABL"><span>APEX BASKETBALL LEAGUE</span></div>
<h1>Commissioner access</h1><p>Sign in to manage official league data and season imports.</p>
${error}
<form method="post" action="/commissioner-login">
<label for="password">Commissioner password</label>
<input id="password" name="password" type="password" autocomplete="current-password" maxlength="200" required>
<button type="submit">SIGN IN</button></form>
<small>Private access for the ABL Commissioner only. This page is not a team GM login.</small>
</main></body></html>`, {
    status: message ? 401 : 200,
    headers: responseHeaders({ "Content-Type": "text/html; charset=utf-8" })
  });
}

async function ipFingerprint(request, secret) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  return base64UrlEncode(await sign("abl-login:" + ip, secret));
}

async function loginBlocked(db, fingerprint, now) {
  const record = await db.prepare("SELECT blocked_until, window_start FROM login_attempts WHERE ip_hash=?")
    .bind(fingerprint).first();
  return Number(record?.blocked_until || 0) > now;
}

async function recordLoginFailure(db, fingerprint, now) {
  const record = await db.prepare("SELECT attempts, window_start FROM login_attempts WHERE ip_hash=?")
    .bind(fingerprint).first();
  const validWindow = record && now - Number(record.window_start) < LOGIN_WINDOW_SECONDS;
  const attempts = validWindow ? Number(record.attempts) + 1 : 1;
  const windowStart = validWindow ? Number(record.window_start) : now;
  const blockedUntil = attempts >= LOGIN_LIMIT ? now + LOGIN_BLOCK_SECONDS : 0;
  await db.prepare(`INSERT INTO login_attempts(ip_hash,attempts,window_start,blocked_until,updated_at)
    VALUES(?,?,?,?,?) ON CONFLICT(ip_hash) DO UPDATE SET
    attempts=excluded.attempts,window_start=excluded.window_start,
    blocked_until=excluded.blocked_until,updated_at=excluded.updated_at`)
    .bind(fingerprint, attempts, windowStart, blockedUntil, now).run();
  return blockedUntil;
}

async function standings(db) {
  const [teamResult, gameResult] = await Promise.all([
    db.prepare("SELECT id,name,abbr,logo_code,conference,division FROM teams ORDER BY name").all(),
    db.prepare("SELECT * FROM games WHERE status='final' ORDER BY game_day ASC, id ASC").all()
  ]);
  const teams = teamResult.results || [];
  const games = gameResult.results || [];
  const table = new Map(teams.map((team) => [team.id, {
    ...team, wins:0, losses:0, gp:0, pf:0, pa:0, homeWins:0, homeLosses:0,
    awayWins:0, awayLosses:0, results:[]
  }]));
  for (const game of games) {
    const home = table.get(game.home_team_id);
    const away = table.get(game.away_team_id);
    if (!home || !away) continue;
    home.gp++; away.gp++;
    home.pf += Number(game.home_score); home.pa += Number(game.away_score);
    away.pf += Number(game.away_score); away.pa += Number(game.home_score);
    if (Number(game.home_score) > Number(game.away_score)) {
      home.wins++; away.losses++; home.homeWins++; away.awayLosses++;
      home.results.push("W"); away.results.push("L");
    } else {
      away.wins++; home.losses++; away.awayWins++; home.homeLosses++;
      home.results.push("L"); away.results.push("W");
    }
  }
  const ordered = [...table.values()].sort((a,b) =>
    b.wins-a.wins || a.losses-b.losses || (b.pf-b.pa)-(a.pf-a.pa) || a.name.localeCompare(b.name)
  );
  const leader = ordered[0] || {wins:0,losses:0};
  return ordered.map((team,index) => {
    const last = team.results.slice(-10);
    let streak = "";
    for (let i=team.results.length-1;i>=0;i--) {
      if (!streak) streak = team.results[i];
      else if (team.results[i] !== streak[0]) break;
      streak += team.results[i];
    }
    return {
      ...team, rank:index+1, pct:team.gp ? (team.wins/team.gp).toFixed(3) : "—",
      gb:team.gp ? (((leader.wins-team.wins)+(team.losses-leader.losses))/2).toFixed(1) : "—",
      diff:team.pf-team.pa, streak:streak || "—",
      l10:last.length ? last.filter(x=>x==="W").length+"-"+last.filter(x=>x==="L").length : "—",
      home:team.gp ? team.homeWins+"-"+team.homeLosses : "—",
      away:team.gp ? team.awayWins+"-"+team.awayLosses : "—"
    };
  });
}

async function playerLeaders(db, category) {
  const valid = new Set(["pts","ast","reb","stl","blk","fgp","tpp","ftp","tov","min","dd","td"]);
  if (!valid.has(category)) category = "pts";
  const query = await db.prepare(`SELECT player_id,player_name,team_id,
    COUNT(DISTINCT game_id) AS gp,
    SUM(points) AS pts,SUM(assists) AS ast,SUM(rebounds) AS reb,
    SUM(steals) AS stl,SUM(blocks) AS blk,SUM(turnovers) AS tov,
    SUM(minutes) AS minutes,SUM(fgm) AS fgm,SUM(fga) AS fga,
    SUM(tpm) AS tpm,SUM(tpa) AS tpa,SUM(ftm) AS ftm,SUM(fta) AS fta,
    SUM(double_double) AS dd,SUM(triple_double) AS td
    FROM player_game_stats GROUP BY player_id,player_name,team_id HAVING COUNT(DISTINCT game_id)>0`).all();
  const fields = {
    pts:["Points per game","PTS",(p)=>p.pts/p.gp],
    ast:["Assists per game","AST",(p)=>p.ast/p.gp],
    reb:["Rebounds per game","REB",(p)=>p.reb/p.gp],
    stl:["Steals per game","STL",(p)=>p.stl/p.gp],
    blk:["Blocks per game","BLK",(p)=>p.blk/p.gp],
    fgp:["Field goal percentage","FG%",(p)=>p.fga?p.fgm/p.fga*100:0],
    tpp:["Three-point percentage","3P%",(p)=>p.tpa?p.tpm/p.tpa*100:0],
    ftp:["Free-throw percentage","FT%",(p)=>p.fta?p.ftm/p.fta*100:0],
    tov:["Turnovers per game","TOV",(p)=>p.tov/p.gp],
    min:["Minutes per game","MIN",(p)=>p.minutes/p.gp],
    dd:["Double-doubles","DD",(p)=>p.dd],
    td:["Triple-doubles","TD",(p)=>p.td]
  };
  const [title,label,value] = fields[category];
  const teams = (await db.prepare("SELECT id,name,abbr,logo_code FROM teams").all()).results || [];
  const teamMap = new Map(teams.map(team=>[team.id,team]));
  const rows = (query.results || []).map((player) => ({
    ...player, team:teamMap.get(player.team_id)?.name || "—",
    value:value(player), display:category.endsWith("p") && ["fgp","tpp","ftp"].includes(category)
      ? value(player).toFixed(1)+"%" : value(player).toFixed(1)
  })).sort((a,b)=>b.value-a.value || a.player_name.localeCompare(b.player_name)).slice(0,50);
  return {category,title,label,rows};
}

async function publicApi(request, env, url) {
  if (request.method !== "GET") return json({error:"Method not allowed."},405,{"Allow":"GET"});
  if (!env.DB) return json({error:"League database is not connected yet."},503);
  const path = url.pathname;
  if (path === "/api/public/state") {
    const state = await env.DB.prepare("SELECT league_name,season_year,current_day,updated_at FROM league_state WHERE id=1").first();
    const [table, games, leaders] = await Promise.all([
      standings(env.DB),
      env.DB.prepare("SELECT * FROM games WHERE status='final' ORDER BY game_day DESC,id DESC LIMIT 8").all(),
      playerLeaders(env.DB,"pts")
    ]);
    return json({state,teams:table,recentGames:games.results||[],leaders:leaders.rows.slice(0,5)});
  }
  if (path === "/api/public/players") {
    const query = (url.searchParams.get("q") || "").trim().slice(0,80);
    if (query.length < 2) return json({players:[],total:0});
    const like = "%" + query + "%";
    const rows = await env.DB.prepare(`SELECT p.id,p.team_id,p.display_name,p.position,p.jersey_number,p.image_data,
      COALESCE(t.name,'Free Agent') AS team_name,t.abbr AS team_abbr
      FROM players p LEFT JOIN teams t ON t.id=p.team_id
      WHERE p.display_name LIKE ? COLLATE NOCASE OR COALESCE(p.first_name,'') LIKE ? COLLATE NOCASE
        OR COALESCE(p.last_name,'') LIKE ? COLLATE NOCASE
      ORDER BY p.display_name COLLATE NOCASE LIMIT 20`).bind(like,like,like).all();
    return json({players:rows.results||[],total:(rows.results||[]).length});
  }
  if (path === "/api/public/teams") {
    return json({teams:await standings(env.DB)});
  }
  if (path === "/api/public/standings") {
    return json({teams:await standings(env.DB)});
  }
  if (path === "/api/public/schedule") {
    const rows = await env.DB.prepare(`SELECT g.*,h.name AS home_name,h.abbr AS home_abbr,h.logo_code AS home_logo,
      a.name AS away_name,a.abbr AS away_abbr,a.logo_code AS away_logo
      FROM games g JOIN teams h ON h.id=g.home_team_id JOIN teams a ON a.id=g.away_team_id
      ORDER BY CASE WHEN g.status='scheduled' THEN 0 ELSE 1 END,g.game_day ASC,g.id DESC LIMIT 500`).all();
    return json({games:rows.results||[]});
  }
  if (path === "/api/public/stats") {
    return json(await playerLeaders(env.DB,url.searchParams.get("stat") || "pts"));
  }
  if (path === "/api/public/team") {
    const requested = url.searchParams.get("team") || "";
    const team = await env.DB.prepare("SELECT * FROM teams WHERE id=? OR name=?").bind(requested,requested).first();
    if (!team) return json({error:"Team not found."},404);
    const [roster,games] = await Promise.all([
      env.DB.prepare("SELECT * FROM players WHERE team_id=? ORDER BY display_name").bind(team.id).all(),
      env.DB.prepare(`SELECT g.*,h.name AS home_name,a.name AS away_name
        FROM games g JOIN teams h ON h.id=g.home_team_id JOIN teams a ON a.id=g.away_team_id
        WHERE g.home_team_id=? OR g.away_team_id=? ORDER BY g.game_day DESC LIMIT 10`).bind(team.id,team.id).all()
    ]);
    const record = (await standings(env.DB)).find(row=>row.id===team.id);
    return json({team,record,roster:roster.results||[],games:games.results||[]});
  }
  return json({error:"Endpoint not found."},404);
}

async function commissionerStatus(db, env) {
  const [state,games,players,imports,latest] = await Promise.all([
    db.prepare("SELECT * FROM league_state WHERE id=1").first(),
    db.prepare("SELECT COUNT(*) AS count FROM games WHERE status='final'").first(),
    db.prepare("SELECT COUNT(*) AS count FROM players").first(),
    db.prepare("SELECT COUNT(*) AS count FROM imports WHERE status='published'").first(),
    db.prepare("SELECT * FROM imports ORDER BY id DESC LIMIT 8").all()
  ]);
  return {state:state||null,games:Number(games?.count||0),players:Number(players?.count||0),imports:Number(imports?.count||0),history:latest.results||[],importEnabled:env.IMPORTS_ENABLED === "true"};
}

async function importSeasonFile(request, env) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_UPLOAD_BYTES + 1024 * 1024) return json({error:"Upload exceeds the 25 MB limit."},413);
  let form;
  try { form = await request.formData(); }
  catch { return json({error:"The upload form could not be read."},400); }
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") return json({error:"Choose a Hoop Land save file first."},400);
  if (file.size < 2 || file.size > MAX_UPLOAD_BYTES) return json({error:"The file must be between 2 bytes and 25 MB."},413);
  let parsed;
  try {
    parsed = await parseHoopLandUpload(new Uint8Array(await file.arrayBuffer()),file.name);
  } catch (error) {
    return json({error:error instanceof Error ? error.message : "The season file could not be read."},422);
  }
  const duplicate = await env.DB.prepare("SELECT id,imported_at FROM imports WHERE file_hash=?").bind(parsed.fileHash).first();
  if (duplicate) return json({status:"duplicate",message:"This file is already uploaded. No data was changed.",importId:duplicate.id,importedAt:duplicate.imported_at},409);

  const current = await env.DB.prepare("SELECT * FROM league_state WHERE id=1").first();
  if (current && current.season_key !== parsed.seasonKey) {
    return json({error:"Wrong season file. The active ABL season is " + current.league_name + " (" + current.season_year + "). Nothing was changed."},409);
  }
  if (current && parsed.day < Number(current.current_day)) {
    return json({error:"Outdated season file. The database is already on Day " + current.current_day + "; this file is Day " + parsed.day + ". Nothing was changed."},409);
  }
  if (parsed.games.length > 350) return json({error:"This upload contains more than 350 game records. Upload the season snapshots in order, one game day at a time."},413);
  const allStats = parsed.games.reduce((sum,game)=>sum+game.stats.length,0);
  if (allStats > 7000) return json({error:"This upload contains too many player box-score lines for one import. Upload season snapshots in chronological order."},413);

  const currentGames = (await env.DB.prepare("SELECT id,source_hash FROM games WHERE season_key=?").bind(parsed.seasonKey).all()).results || [];
  const existing = new Map(currentGames.map(row=>[row.id,row.source_hash]));
  const mappedGames = [];
  for (const game of parsed.games) {
    const id = parsed.seasonKey + ":" + (game.sourceId ? "g:" + game.sourceId : "d:" + game.day + ":" + game.homeTeamId + ":" + game.awayTeamId);
    const perGameHash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({
      ...game, sourceFile:undefined
    })));
    const sourceHash = base64UrlEncode(new Uint8Array(perGameHash));
    mappedGames.push({...game,id,sourceHash});
  }
  const added = mappedGames.filter(game=>!existing.has(game.id)).length;
  const updated = mappedGames.filter(game=>existing.has(game.id) && existing.get(game.id)!==game.sourceHash).length;
  const now = new Date().toISOString();

  // Staging is invisible to public pages. The final publish is one D1 batch.
  await env.DB.prepare("DELETE FROM import_stage_games WHERE import_hash=?").bind(parsed.fileHash).run();
  await env.DB.prepare("DELETE FROM import_stage_stats WHERE import_hash=?").bind(parsed.fileHash).run();
  await env.DB.prepare("DELETE FROM import_stage_players WHERE import_hash=?").bind(parsed.fileHash).run();

  const staged = [];
  for (const game of mappedGames) {
    staged.push(env.DB.prepare(`INSERT INTO import_stage_games
      (import_hash,game_id,source_game_id,season_key,game_day,game_date,home_team_id,away_team_id,home_score,away_score,status,source_hash)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
        parsed.fileHash,game.id,game.sourceId,parsed.seasonKey,game.day,game.date,
        game.homeTeamId,game.awayTeamId,game.homeScore,game.awayScore,game.status,game.sourceHash
      ));
    for (const player of game.stats) {
      staged.push(env.DB.prepare(`INSERT INTO import_stage_stats
        (import_hash,game_id,player_id,player_name,team_id,minutes,points,rebounds,assists,steals,blocks,turnovers,fouls,fgm,fga,tpm,tpa,ftm,fta,double_double,triple_double)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
          parsed.fileHash,game.id,player.playerId,player.name,player.teamId,
          player.minutes,player.points,player.rebounds,player.assists,player.steals,player.blocks,
          player.turnovers,0,player.fgm,player.fga,player.tpm,player.tpa,player.ftm,player.fta,
          player.doubleDouble,player.tripleDouble
        ));
    }
  }
  for (const player of parsed.players) {
    staged.push(env.DB.prepare(`INSERT INTO import_stage_players(import_hash,player_id,team_id,display_name,first_name,last_name,position,jersey_number)
      VALUES(?,?,?,?,?,?,?,?)`).bind(parsed.fileHash,player.id,player.teamId,player.name,player.firstName,player.lastName,player.position,player.jerseyNumber));
  }

  try {
    for (let i=0;i<staged.length;i+=75) await env.DB.batch(staged.slice(i,i+75));
    const commit = [
      env.DB.prepare(`INSERT INTO games(id,source_game_id,season_key,game_day,game_date,home_team_id,away_team_id,home_score,away_score,status,source_hash,updated_at)
        SELECT game_id,source_game_id,season_key,game_day,game_date,home_team_id,away_team_id,home_score,away_score,status,source_hash,? 
        FROM import_stage_games WHERE import_hash=? AND 1=1
        ON CONFLICT(id) DO UPDATE SET source_game_id=excluded.source_game_id,season_key=excluded.season_key,
        game_day=excluded.game_day,game_date=excluded.game_date,home_team_id=excluded.home_team_id,
        away_team_id=excluded.away_team_id,home_score=excluded.home_score,away_score=excluded.away_score,
        status=excluded.status,source_hash=excluded.source_hash,updated_at=excluded.updated_at`).bind(now,parsed.fileHash),
      env.DB.prepare("DELETE FROM player_game_stats WHERE game_id IN (SELECT DISTINCT game_id FROM import_stage_stats WHERE import_hash=?)").bind(parsed.fileHash),
      env.DB.prepare(`INSERT INTO player_game_stats(game_id,player_id,player_name,team_id,minutes,points,rebounds,assists,steals,blocks,turnovers,fouls,fgm,fga,tpm,tpa,ftm,fta,double_double,triple_double)
        SELECT game_id,player_id,player_name,team_id,minutes,points,rebounds,assists,steals,blocks,turnovers,fouls,fgm,fga,tpm,tpa,ftm,fta,double_double,triple_double
        FROM import_stage_stats WHERE import_hash=?`).bind(parsed.fileHash)
    ];
    if (parsed.players.length) {
      // Carry manual headshots onto the matching player imported from Hoop Land.
      commit.push(env.DB.prepare(`UPDATE import_stage_players SET image_data=(
        SELECT p.image_data FROM players p
        WHERE p.id LIKE 'manual:%' AND p.team_id=import_stage_players.team_id
          AND LOWER(TRIM(p.display_name))=LOWER(TRIM(import_stage_players.display_name))
          AND p.image_data IS NOT NULL LIMIT 1
      ) WHERE import_hash=?`).bind(parsed.fileHash));
      commit.push(env.DB.prepare(`DELETE FROM players WHERE id LIKE 'manual:%' AND EXISTS (
        SELECT 1 FROM import_stage_players s
        WHERE s.import_hash=? AND s.team_id=players.team_id
          AND LOWER(TRIM(s.display_name))=LOWER(TRIM(players.display_name))
      )`).bind(parsed.fileHash));
      commit.push(env.DB.prepare("DELETE FROM players WHERE id NOT LIKE 'manual:%'"));
      commit.push(env.DB.prepare(`INSERT INTO players(id,team_id,display_name,first_name,last_name,position,jersey_number,image_data,updated_at)
        SELECT player_id,team_id,display_name,first_name,last_name,position,jersey_number,image_data,?
        FROM import_stage_players WHERE import_hash=? AND 1=1
        ON CONFLICT(id) DO UPDATE SET team_id=excluded.team_id,display_name=excluded.display_name,
        first_name=excluded.first_name,last_name=excluded.last_name,position=excluded.position,
        jersey_number=excluded.jersey_number,image_data=COALESCE(excluded.image_data,players.image_data),updated_at=excluded.updated_at`).bind(now,parsed.fileHash));
    }
    commit.push(env.DB.prepare(`INSERT INTO league_state(id,league_name,season_key,season_year,current_day,league_type,updated_at)
      VALUES(1,?,?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET league_name=excluded.league_name,
      season_key=excluded.season_key,season_year=excluded.season_year,current_day=MAX(league_state.current_day,excluded.current_day),
      league_type=excluded.league_type,updated_at=excluded.updated_at`)
      .bind(parsed.leagueName,parsed.seasonKey,parsed.seasonYear,Math.max(parsed.day,Number(current?.current_day||0)),now));
    commit.push(env.DB.prepare(`INSERT INTO imports(file_hash,file_name,season_key,season_day,status,message,games_added,games_updated,players_updated)
      VALUES(?,?,?,?,?,?,?,?,?)`).bind(parsed.fileHash,parsed.fileName,parsed.seasonKey,parsed.day,"published",
      "Validated and published. " + added + " new games; " + updated + " corrected games.",added,updated,parsed.players.length));
    commit.push(env.DB.prepare("DELETE FROM import_stage_stats WHERE import_hash=?").bind(parsed.fileHash));
    commit.push(env.DB.prepare("DELETE FROM import_stage_games WHERE import_hash=?").bind(parsed.fileHash));
    commit.push(env.DB.prepare("DELETE FROM import_stage_players WHERE import_hash=?").bind(parsed.fileHash));
    await env.DB.batch(commit);
  } catch (error) {
    return json({error:"The import was validated, but the database could not publish it. No staged data is visible. Retry the same file after the database issue is resolved.",detail:String(error).slice(0,300)},500);
  }

  return json({
    status:"published",message:"Season file validated and published.",
    seasonDay:parsed.day,gamesAdded:added,gamesUpdated:updated,
    playerBoxScores:allStats,rosterPlayers:parsed.players.length,
    notice:"Earlier game days were preserved. Re-uploading this exact file will be detected as a duplicate."
  },201);
}

async function listCommissionerPlayers(db, url) {
  const query = (url.searchParams.get("q") || "").trim().slice(0,80);
  const teamId = (url.searchParams.get("team") || "").trim().slice(0,80);
  const where = ["1=1"];
  const values = [];
  if (query) {
    const like = "%" + query + "%";
    where.push("(p.display_name LIKE ? COLLATE NOCASE OR COALESCE(p.first_name,'') LIKE ? COLLATE NOCASE OR COALESCE(p.last_name,'') LIKE ? COLLATE NOCASE)");
    values.push(like,like,like);
  }
  if (teamId === "free-agent") {
    where.push("p.team_id IS NULL");
  } else if (teamId) {
    where.push("p.team_id=?");
    values.push(teamId);
  }
  const filter = where.join(" AND ");
  const [rows,count] = await Promise.all([
    db.prepare(`SELECT p.id,p.team_id,p.display_name,p.first_name,p.last_name,p.position,p.jersey_number,p.image_data,p.updated_at,
      COALESCE(t.name,'Free Agent') AS team_name,t.abbr AS team_abbr
      FROM players p LEFT JOIN teams t ON t.id=p.team_id
      WHERE ${filter} ORDER BY p.display_name COLLATE NOCASE LIMIT 100`).bind(...values).all(),
    db.prepare(`SELECT COUNT(*) AS count FROM players p WHERE ${filter}`).bind(...values).first()
  ]);
  return {players:rows.results||[],total:Number(count?.count||0),limit:100};
}

async function createCommissionerPlayer(request, db, url) {
  if (request.headers.get("Origin") !== url.origin) return json({error:"Forbidden."},403);
  if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) {
    return json({error:"Send player details as JSON."},415);
  }
  let body;
  try { body = await request.json(); }
  catch { return json({error:"The player details could not be read."},400); }
  const displayName = String(body.displayName || body.name || "").trim().replace(/\s+/g," ");
  const requestedTeam = String(body.teamId ?? "").trim();
  const teamId = requestedTeam === "free-agent" ? null : requestedTeam;
  const position = String(body.position || "").trim().toUpperCase();
  const jerseyNumber = String(body.jerseyNumber ?? "").trim();
  const imageData = String(body.imageData || "").trim();
  const allowedImagePrefix = ["data:image/webp;base64,","data:image/jpeg;base64,","data:image/png;base64,"]
    .some(prefix => imageData.startsWith(prefix));
  const imagePayload = imageData.split(",")[1] || "";
  if (imageData && (imageData.length > 80000 || !allowedImagePrefix || !/^[A-Za-z0-9+/]+={0,2}$/.test(imagePayload))) {
    return json({error:"Player photos must be JPG, PNG or WebP and no larger than the resized photo limit."},400);
  }
  if (!displayName || displayName.length > 80) return json({error:"Enter a player name between 1 and 80 characters."},400);
  if (!requestedTeam || (teamId && teamId.length > 80)) return json({error:"Select an ABL team or Free Agent."},400);
  if (position.length > 12) return json({error:"Position must be 12 characters or fewer."},400);
  if (jerseyNumber && (!/^\d{1,2}$/.test(jerseyNumber) || Number(jerseyNumber)>99)) {
    return json({error:"Jersey number must be between 0 and 99."},400);
  }
  const team = teamId ? await db.prepare("SELECT id,name,abbr FROM teams WHERE id=?").bind(teamId).first() : null;
  if (teamId && !team) return json({error:"That team is not one of the 16 ABL franchises."},400);
  const duplicate = await db.prepare("SELECT id,display_name FROM players WHERE team_id IS ? AND LOWER(TRIM(display_name))=LOWER(TRIM(?)) LIMIT 1")
    .bind(teamId,displayName).first();
  if (duplicate) return json({error:"A player with that name is already registered to " + (team?.name || "Free Agent") + "."},409);
  const parts = displayName.split(/\s+/);
  const firstName = String(body.firstName || parts.shift() || "").trim().slice(0,40);
  const lastName = String(body.lastName || parts.join(" ")).trim().slice(0,40);
  const id = "manual:" + crypto.randomUUID();
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO players(id,team_id,display_name,first_name,last_name,position,jersey_number,image_data,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?)`).bind(id,teamId,displayName,firstName,lastName,position||null,jerseyNumber||null,imageData||null,now).run();
  return json({message:"Player added to the ABL player database.",player:{
    id,team_id:teamId,display_name:displayName,first_name:firstName,last_name:lastName,
    position:position||null,jersey_number:jerseyNumber||null,image_data:imageData||null,
    team_name:team?.name || "Free Agent",team_abbr:team?.abbr || null,updated_at:now
  }},201);
}

async function updateCommissionerPlayerTeam(request, db, url) {
  if (request.headers.get("Origin") !== url.origin) return json({error:"Forbidden."},403);
  if (!(request.headers.get("Content-Type") || "").toLowerCase().includes("application/json")) {
    return json({error:"Send the player update as JSON."},415);
  }
  let body;
  try { body = await request.json(); }
  catch { return json({error:"The player update could not be read."},400); }
  const id = String(body.id || "").trim();
  const requestedTeam = String(body.teamId ?? "").trim();
  const teamId = requestedTeam === "free-agent" ? null : requestedTeam;
  if (!id || id.length > 160) return json({error:"Choose a valid player record."},400);
  if (!requestedTeam || (teamId && teamId.length > 80)) return json({error:"Select an ABL team or Free Agent."},400);
  const player = await db.prepare("SELECT id,display_name FROM players WHERE id=?").bind(id).first();
  if (!player) return json({error:"That player could not be found. Refresh the player list and try again."},404);
  const team = teamId ? await db.prepare("SELECT id,name,abbr FROM teams WHERE id=?").bind(teamId).first() : null;
  if (teamId && !team) return json({error:"That team is not one of the 16 ABL franchises."},400);
  const duplicate = await db.prepare(`SELECT id FROM players
    WHERE id<>? AND team_id IS ? AND LOWER(TRIM(display_name))=LOWER(TRIM(?)) LIMIT 1`)
    .bind(id,teamId,player.display_name).first();
  if (duplicate) return json({error:"Another player with that name is already registered to " + (team?.name || "Free Agent") + "."},409);
  const now = new Date().toISOString();
  await db.prepare("UPDATE players SET team_id=?,updated_at=? WHERE id=?").bind(teamId,now,id).run();
  return json({message:player.display_name + " is now assigned to " + (team?.name || "Free Agent") + ".",player:{
    id,team_id:teamId,display_name:player.display_name,team_name:team?.name || "Free Agent",
    team_abbr:team?.abbr || null,updated_at:now
  }});
}
async function deleteCommissionerPlayer(db, url) {
  const id = (url.searchParams.get("id") || "").trim();
  if (!id || id.length > 160) return json({error:"Choose a valid player record."},400);
  if (!id.startsWith("manual:")) {
    return json({error:"Only players manually added in the Commissioner Console can be deleted here. Imported Hoop Land players are protected."},403);
  }
  const player = await db.prepare("SELECT id,display_name FROM players WHERE id=?").bind(id).first();
  if (!player) return json({error:"That player no longer exists. Refresh the player list."},404);
  const stats = await db.prepare("SELECT COUNT(*) AS count FROM player_game_stats WHERE player_id=?").bind(id).first();
  if (Number(stats?.count || 0) > 0) {
    return json({error:"This player has game statistics attached. The record was not deleted so historical stats are preserved."},409);
  }
  const result = await db.prepare("DELETE FROM players WHERE id=? AND id LIKE 'manual:%'").bind(id).run();
  if (Number(result?.meta?.changes || 0) !== 1) {
    return json({error:"The player could not be deleted. Refresh the player list and try again."},409);
  }
  return json({message:player.display_name + " was deleted from the ABL player database."});
}

async function handleCommissionerApi(request, env, url) {
  if (!env.DB) return json({error:"League database is not configured."},503);
  if (url.pathname === "/api/commissioner/status" && request.method === "GET") {
    return json(await commissionerStatus(env.DB,env));
  }
  if (url.pathname === "/api/commissioner/players" && request.method === "GET") {
    const data = await listCommissionerPlayers(env.DB,url);
    return json(data);
  }
  if (url.pathname === "/api/commissioner/players" && request.method === "POST") {
    return createCommissionerPlayer(request,env.DB,url);
  }
  if (url.pathname === "/api/commissioner/players" && request.method === "PUT") {
    return updateCommissionerPlayerTeam(request,env.DB,url);
  }
  if (url.pathname === "/api/commissioner/players" && request.method === "DELETE") {
    if (request.headers.get("Origin") !== url.origin) return json({error:"Forbidden."},403);
    return deleteCommissionerPlayer(env.DB,url);
  }
  if (url.pathname === "/api/commissioner/imports" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM imports ORDER BY id DESC LIMIT 50").all();
    return json({imports:rows.results||[]});
  }
  if (url.pathname === "/api/commissioner/import" && request.method === "POST") {
    if (env.IMPORTS_ENABLED !== "true") return json({error:"Season imports are locked until the parser is verified against a real ABL Hoop Land save. No data was changed."},503);
    if (request.headers.get("Origin") !== url.origin) return json({error:"Forbidden."},403);
    return importSeasonFile(request,env);
  }
  return json({error:"Commissioner endpoint not found."},404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "GET" && path === "/abl-data.js") {
      return new Response(STATIC_PAGES.ablDataJs,{
        status:200,
        headers:responseHeaders({"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store"})
      });
    }

    if (request.method === "GET" && path === "/team.html") {
      return new Response(STATIC_PAGES.teamHtml,{
        status:200,
        headers:responseHeaders({"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"})
      });
    }


    if (path === "/commissioner-login") {
      if (request.method === "GET") return loginPage();
      if (request.method !== "POST") return new Response("Method not allowed",{status:405});
      if (request.headers.get("Origin") !== url.origin) return new Response("Forbidden",{status:403});
      if (!env.COMMISSIONER_PASSWORD || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.DB) {
        return new Response("Commissioner login is not configured yet.",{
          status:503,headers:responseHeaders({"Content-Type":"text/plain; charset=utf-8"})
        });
      }
      const now = Math.floor(Date.now()/1000);
      const fingerprint = await ipFingerprint(request,env.SESSION_SECRET);
      if (await loginBlocked(env.DB,fingerprint,now)) {
        return loginPage("Too many sign-in attempts. Please try again in 15 minutes.");
      }
      let form;
      try { form = await request.formData(); } catch { return loginPage("Invalid sign-in request."); }
      const password = String(form.get("password") || "");
      if (!(await secureEqual(password,env.COMMISSIONER_PASSWORD))) {
        const blocked = await recordLoginFailure(env.DB,fingerprint,now);
        return loginPage(blocked ? "Too many failed attempts. Sign-in is temporarily locked." : "Password not accepted.");
      }
      await env.DB.prepare("DELETE FROM login_attempts WHERE ip_hash=?").bind(fingerprint).run();
      const token = await createSession(env.SESSION_SECRET);
      return new Response(null,{
        status:303,headers:responseHeaders({
          Location:"/commissioner.html",
          "Set-Cookie":`${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`
        })
      });
    }

    if (path === "/commissioner-logout") {
      if (request.method !== "POST" || request.headers.get("Origin") !== url.origin) return new Response("Forbidden",{status:403});
      return new Response(null,{
        status:303,headers:responseHeaders({
          Location:"/commissioner-login",
          "Set-Cookie":`${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`
        })
      });
    }

    if (path.startsWith("/api/public/")) return publicApi(request,env,url);

    if (path.startsWith("/api/commissioner/")) {
      const authenticated = await verifySession(cookieValue(request,COOKIE_NAME),env.SESSION_SECRET);
      if (!authenticated) return json({error:"Unauthorized."},401);
      return handleCommissionerApi(request,env,url);
    }

    if (path === "/commissioner.html") {
      const authenticated = await verifySession(cookieValue(request,COOKIE_NAME),env.SESSION_SECRET);
      if (!authenticated) return Response.redirect(new URL("/commissioner-login",url),302);
      return new Response(STATIC_PAGES.commissionerHtml,{
        status:200,
        headers:responseHeaders({"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store"})
      });
    }

    if (path.startsWith("/api/")) return json({error:"Endpoint not found."},404);
    return env.ASSETS.fetch(request);
  }
};
