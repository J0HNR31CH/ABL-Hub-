import test from "node:test";
import assert from "node:assert/strict";
import { parseHoopLandUpload } from "../src/hoopland.js";

const franchises = [
  "Atlanta Hawks","Boston Celtics","Chicago Bulls","Cleveland Cavaliers",
  "Dallas Mavericks","Denver Nuggets","Golden State Warriors","Houston Rockets",
  "Indiana Pacers","Los Angeles Lakers","Miami Heat","Minnesota Timberwolves",
  "New York Knicks","Orlando Magic","Philadelphia 76ers","Phoenix Suns"
];

function sampleSave(overrides = {}) {
  const teams = franchises.map((name,index)=>({
    tid:index+1,
    city:name.split(" ").slice(0,-1).join(" "),
    name:name.split(" ").slice(-1)[0],
    roster:[]
  }));
  teams[0].roster = [{pid:101,fn:"Sample",ln:"Guard",pos:2}];
  teams[1].roster = [{pid:102,fn:"Test",ln:"Center",pos:8}];

  return {
    leagueName:"ABL",
    leagueType:0,
    meta:{dataType:6,version:"test"},
    teams,
    season:{
      mode:1,
      currentYear:2026,
      currentDay:2,
      schedule:[
        {
          gid:9001,
          day:1,
          homeTeamId:1,
          awayTeamId:2,
          homeScore:82,
          awayScore:76,
          homeTeam:{tid:1,players:[{
            pid:101,fn:"Sample",ln:"Guard",MIN:"32:00",PTS:24,OREB:2,DREB:4,AST:5,STL:2,BLK:0,TO:1,FGM:9,FGA:17,TPM:3,TPA:7,FTM:3,FTA:4
          }]},
          awayTeam:{tid:2,players:[{
            pid:102,fn:"Test",ln:"Center",MIN:"29:30",PTS:12,REB:11,AST:1,STL:0,BLK:2,TO:2,FGM:5,FGA:10,TPM:0,TPA:0,FTM:2,FTA:3
          }]}
        },
        {
          gid:9002,
          day:3,
          homeTeamId:3,
          awayTeamId:4
        }
      ]
    },
    ...overrides
  };
}

async function parse(object, filename = "PRO_LEAGUE_SAVE_FILE") {
  const bytes = new TextEncoder().encode(JSON.stringify(object));
  return parseHoopLandUpload(bytes,filename);
}

test("recognizes Pro Commissioner Mode and all 16 ABL franchises", async () => {
  const result = await parse(sampleSave());
  assert.equal(result.teams.length,16);
  assert.equal(result.seasonKey,"abl:2026");
  assert.equal(result.day,2);
});

test("reads final score, upcoming fixtures and player box-score fields", async () => {
  const result = await parse(sampleSave());
  assert.equal(result.games.length,2);
  const finalGame = result.games.find(game=>game.status==="final");
  const upcoming = result.games.find(game=>game.status==="scheduled");
  assert.equal(finalGame.homeScore,82);
  assert.equal(finalGame.awayScore,76);
  assert.equal(upcoming.day,3);
  assert.equal(upcoming.homeScore,null);
  assert.equal(finalGame.stats.length,2);

  const guard = finalGame.stats.find(player=>player.playerId==="101");
  assert.equal(guard.points,24);
  assert.equal(guard.rebounds,6);
  assert.equal(guard.minutes,32);
  assert.equal(guard.assists,5);
  assert.equal(guard.fgm,9);
  assert.equal(guard.tpm,3);
});

test("rejects College League saves", async () => {
  await assert.rejects(
    parse(sampleSave({leagueType:1})),
    /Pro League/
  );
});

test("rejects Franchise Mode saves", async () => {
  const save = sampleSave();
  save.season.mode = 0;
  await assert.rejects(parse(save),/Commissioner Mode/);
});

test("rejects saves that do not include all 16 ABL franchises", async () => {
  const save = sampleSave();
  save.teams.pop();
  await assert.rejects(parse(save),/16 required/);
});

test("rejects a file without readable completed games", async () => {
  const save = sampleSave();
  save.season.schedule = [{gid:1,day:1,homeTeamId:1,awayTeamId:2}];
  await assert.rejects(parse(save),/no completed game results/);
});

test("rejects malformed input", async () => {
  const invalid = new TextEncoder().encode("{not json");
  await assert.rejects(parseHoopLandUpload(invalid,"bad-save"),/valid Hoop Land JSON/);
});
