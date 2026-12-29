(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[char]);
  const teamLogo = (code) => "https://a.espncdn.com/i/teamlogos/nba/500/" + encodeURIComponent(code || "") + ".png";
  const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
  const fmt = (value, digits = 1) => Number(value || 0).toFixed(digits);
  const statLabel = (stat) => ({
    pts:"PTS",ast:"AST",reb:"REB",stl:"STL",blk:"BLK",fgp:"FG%",tpp:"3P%",ftp:"FT%",tov:"TOV",min:"MIN",dd:"DD",td:"TD"
  })[stat] || "PTS";

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials:"same-origin",
      cache:"no-store",
      ...options,
      headers: options.body instanceof FormData ? options.headers : {
        "Accept":"application/json",
        ...(options.headers || {})
      }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || payload.message || ("Request failed (" + response.status + ")"));
      error.status = response.status;
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  function empty(message) {
    return '<div class="empty">' + esc(message) + "</div>";
  }

  function gameCard(game, teamMap = new Map()) {
    const home = teamMap.get(game.home_team_id) || {
      name:game.home_name || game.home_team_id, abbr:game.home_abbr || "HOME", logo_code:game.home_logo
    };
    const away = teamMap.get(game.away_team_id) || {
      name:game.away_name || game.away_team_id, abbr:game.away_abbr || "AWAY", logo_code:game.away_logo
    };
    return '<article class="score-card"><div class="score-date">DAY ' + esc(game.game_day) +
      (game.game_date ? '<span>' + esc(game.game_date) + '</span>' : "") +
      '</div><div class="score-card-main"><div class="score-status">FINAL</div>' +
      '<div class="score-team"><span>' + esc(away.abbr || away.name) + ' <small>' + esc(away.name) +
      '</small></span><b>' + esc(game.away_score) + '</b></div>' +
      '<div class="score-team"><span>' + esc(home.abbr || home.name) + ' <small>' + esc(home.name) +
      '</small></span><b>' + esc(game.home_score) + '</b></div></div>' +
      '<div class="score-footer">' + esc(home.name) + ' vs ' + esc(away.name) + '</div></article>';
  }

  async function loadHome() {
    const track = $(".score-track");
    if (!track) return;
    try {
      const data = await api("/api/public/state");
      const map = new Map((data.teams || []).map(team => [team.id, team]));
      const recent = data.recentGames || [];
      track.innerHTML = recent.length
        ? recent.map(game => gameCard(game,map)).join("")
        : '<div class="score-empty"><strong>NO GAMES POSTED</strong><span>Official results will appear after a valid season import.</span></div>' +
          '<div class="score-empty"><strong>SEASON NOT STARTED</strong><span>No completed ABL games have been published.</span></div>';
      const standingsPanel = $("#standings .empty");
      if (standingsPanel) {
        const leaders = (data.teams || []).slice(0,5);
        standingsPanel.innerHTML = leaders.length && leaders.some(t=>t.gp)
          ? leaders.map(t=>'<div style="display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #292929"><span>' +
            esc(t.name) + '</span><b>' + esc(t.wins) + '-' + esc(t.losses) + '</b></div>').join("")
          : esc("Standings will update after official game results are imported.");
      }
      const schedulePanel = $("#schedule .empty");
      if (schedulePanel) schedulePanel.textContent = recent.length
        ? recent.length + " recent official results are available. Open the schedule for the full game log."
        : "No fixtures or results have been published yet.";
      const statsGrid = $(".stat-grid");
      if (statsGrid && data.leaders?.length) {
        const leader = data.leaders[0];
        statsGrid.innerHTML = [
          ["PTS", "Points leader", leader.player_name + " · " + fmt(number(leader.pts)/Math.max(1,number(leader.gp)))],
          ["REB", "Rebounds leader", leader.player_name + " · " + fmt(number(leader.reb)/Math.max(1,number(leader.gp)))],
          ["AST", "Assists leader", leader.player_name + " · " + fmt(number(leader.ast)/Math.max(1,number(leader.gp)))]
        ].map(([value,label,detail])=>'<div class="stat"><strong>' + esc(value) + '</strong><span>' + esc(label) + '<br>' + esc(detail) + '</span></div>').join("");
      }
    } catch (error) {
      track.innerHTML = '<div class="score-empty"><strong>LIVE DATA UNAVAILABLE</strong><span>' + esc(error.message) + '</span></div>';
    }
  }

  async function loadStandings() {
    const body = $("main table tbody");
    if (!body) return;
    try {
      const data = await api("/api/public/standings");
      const teams = data.teams || [];
      body.innerHTML = teams.map(team => '<tr style="border-bottom:1px solid #242424">' +
        '<td style="padding:12px 8px"><a style="color:#f5f5f5;text-decoration:none;font-weight:bold;display:flex;align-items:center;gap:8px" href="team.html?team=' +
        encodeURIComponent(team.id) + '"><img src="' + esc(teamLogo(team.logo_code)) + '" alt="" style="width:30px;height:30px;object-fit:contain">' +
        esc(team.name) + '</a></td><td>' + esc(team.gp || "—") + '</td><td>' + esc(team.gp ? team.wins : "—") +
        '</td><td>' + esc(team.gp ? team.losses : "—") + '</td><td>' + esc(team.pct) + '</td><td>' + esc(team.gb) +
        '</td><td>' + esc(team.home) + '</td><td>' + esc(team.away) + '</td><td>' + esc(team.gp ? team.pf : "—") +
        '</td><td>' + esc(team.gp ? team.pa : "—") + '</td><td>' + esc(team.gp ? (team.diff>0?"+":"")+team.diff : "—") +
        '</td><td>' + esc(team.streak) + '</td><td>' + esc(team.l10) + '</td></tr>').join("");
    } catch (error) {
      body.innerHTML = '<tr><td colspan="13">' + esc(error.message) + '</td></tr>';
    }
  }

  function resultList(games) {
    if (!games.length) return empty("No official game results have been published yet.");
    return '<div class="results-list">' + games.map(game =>
      '<article style="display:flex;justify-content:space-between;gap:14px;align-items:center;padding:13px 0;border-bottom:1px solid #292929">' +
      '<div><b>DAY ' + esc(game.game_day) + '</b><div style="font-size:12px;color:#aaa">' +
      esc(game.away_name) + ' at ' + esc(game.home_name) + '</div></div>' +
      '<b style="white-space:nowrap">' + esc(game.away_score) + ' – ' + esc(game.home_score) + '</b></article>'
    ).join("") + "</div>";
  }

  async function loadSchedule() {
    const panels = $$(".panel");
    if (panels.length < 2) return;
    try {
      const data = await api("/api/public/schedule");
      const games = data.games || [];
      const completed = games.filter(game => game.status === "final");
      const upcoming = games.filter(game => game.status === "scheduled").sort((a,b)=>a.game_day-b.game_day);
      panels[0].innerHTML = "<h2>Latest results</h2>" + resultList(completed.slice().reverse().slice(0,20));
      panels[1].innerHTML = "<h2>Upcoming games</h2>" + (upcoming.length
        ? '<div class="results-list">' + upcoming.map(game =>
          '<article style="display:flex;justify-content:space-between;gap:14px;align-items:center;padding:13px 0;border-bottom:1px solid #292929">' +
          '<div><b>DAY ' + esc(game.game_day) + '</b><div style="font-size:12px;color:#aaa">' + esc(game.away_name) + ' at ' + esc(game.home_name) +
          '</div></div><span class="status">SCHEDULED</span></article>').join("") + '</div>'
        : empty("No future fixtures are available in the current Hoop Land import."));
      if (panels[2]) {
        const byDay = new Map();
        games.forEach(game => {
          const value = byDay.get(game.game_day) || {final:0,scheduled:0};
          if (game.status === "final") value.final++;
          else value.scheduled++;
          byDay.set(game.game_day,value);
        });
        const days = [...byDay.entries()].sort((a,b)=>a[0]-b[0]);
        const tbody = $("tbody",panels[2]);
        if (tbody) tbody.innerHTML = days.map(([day,count])=>'<tr><td>Day ' + esc(day) + '</td><td>' +
          (count.final ? 'Completed' : 'Scheduled') + '</td><td>' + esc(count.final) + ' final · ' + esc(count.scheduled) + ' upcoming</td></tr>').join("") ||
          '<tr><td colspan="3">No imported game days</td></tr>';
      }
    } catch (error) {
      panels[0].innerHTML = "<h2>Latest results</h2>" + empty(error.message);
    }
  }

  async function loadStats(category = "pts") {
    const rows = $("#leaderRows");
    if (!rows) return;
    try {
      const data = await api("/api/public/stats?stat=" + encodeURIComponent(category));
      const title = $("#leaderTitle");
      const description = $("#leaderDescription");
      const heading = $("#valueHeading");
      if (title) title.textContent = data.title || "Player leaders";
      if (heading) heading.textContent = data.label || statLabel(category);
      if (description) description.textContent = "Official player averages and totals calculated from imported box scores.";
      rows.innerHTML = data.rows?.length ? data.rows.map((player,index) =>
        '<tr><td>' + (index+1) + '</td><td><b>' + esc(player.player_name) + '</b></td><td>' + esc(player.team) +
        '</td><td>' + esc(player.gp) + '</td><td>' + esc(player.display) + '</td></tr>'
      ).join("") : '<tr class="empty-row"><td colspan="5"><strong>No player stats published yet</strong>Player box scores will populate this leaderboard after a validated import.</td></tr>';
    } catch (error) {
      rows.innerHTML = '<tr class="empty-row"><td colspan="5">' + esc(error.message) + '</td></tr>';
    }
  }

  async function loadTeam() {
    const nameHeading = $("#name");
    if (!nameHeading) return;
    const requested = new URLSearchParams(location.search).get("team") || "";
    try {
      const data = await api("/api/public/team?team=" + encodeURIComponent(requested));
      const team = data.team;
      const record = data.record || {};
      nameHeading.textContent = team.name;
      document.title = team.name + " | ABL";
      const logo = $("#team-logo");
      if (logo) { logo.src = teamLogo(team.logo_code); logo.alt = team.name + " logo"; }
      const recordCells = $$(".record-grid .record b");
      [record.wins,record.losses,record.pct,record.pf,record.pa].forEach((value,index)=>{
        if (recordCells[index]) recordCells[index].textContent = value === undefined ? "—" : value;
      });
      const panels = $$(".profile-grid .panel");
      if (panels[0]) {
        panels[0].innerHTML = "<h2>Roster</h2>" + (data.roster.length
          ? '<div class="table-scroll"><table style="min-width:320px"><thead><tr><th>PLAYER</th><th>POS</th></tr></thead><tbody>' +
            data.roster.map(player=>'<tr><td><span class="roster-player">' +
              (player.image_data ? '<img src="' + esc(player.image_data) + '" alt="" loading="lazy">' :
                '<span class="roster-fallback">' + esc((player.display_name || "?").slice(0,1).toUpperCase()) + '</span>') +
              '<b>' + esc(player.display_name) + '</b></span></td><td>' + esc(player.position || "—") + '</td></tr>').join("") +
            '</tbody></table></div>'
          : empty("No roster has been imported for this team yet."));
      }
      if (panels[1]) panels[1].innerHTML = "<h2>Conference & division</h2>" + empty("Conference and division assignments have not been finalized.");
      if (panels[2]) panels[2].innerHTML = "<h2>Team statistics</h2>" +
        '<div class="rows"><div class="item"><span>Points per game</span><b>' + esc(record.gp ? fmt(record.pf/record.gp) : "—") +
        '</b></div><div class="item"><span>Points allowed per game</span><b>' + esc(record.gp ? fmt(record.pa/record.gp) : "—") +
        '</b></div><div class="item"><span>Point differential</span><b>' + esc(record.gp ? record.diff : "—") + '</b></div></div>';
      if (panels[3]) panels[3].innerHTML = "<h2>Schedule & results</h2>" + resultList(data.games || []);
    } catch (error) {
      nameHeading.textContent = "Team not found";
      const logo = $("#team-logo");
      if (logo) logo.style.display = "none";
    }
  }

  function makePlayerImageData(file) {
    return new Promise((resolve,reject) => {
      if (!file) { resolve(""); return; }
      if (!["image/jpeg","image/png","image/webp"].includes(file.type)) { reject(new Error("Choose a JPG, PNG or WebP image.")); return; }
      if (file.size > 5 * 1024 * 1024) { reject(new Error("Choose an image smaller than 5 MB.")); return; }
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        try {
          const scale = Math.min(1,256 / Math.max(image.naturalWidth,image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1,Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1,Math.round(image.naturalHeight * scale));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("This browser cannot process the player image.");
          context.fillStyle = "#111"; context.fillRect(0,0,canvas.width,canvas.height);
          context.drawImage(image,0,0,canvas.width,canvas.height);
          let data = "";
          for (const quality of [0.78,0.68,0.58,0.48,0.38]) {
            data = canvas.toDataURL("image/webp",quality);
            if (!data.startsWith("data:image/webp")) data = canvas.toDataURL("image/jpeg",quality);
            if (data.length <= 80000) break;
          }
          if (!data || data.length > 80000) throw new Error("That photo is too detailed to save. Choose another image.");
          resolve(data);
        } catch (error) { reject(error); }
      };
      image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error("The selected image could not be opened.")); };
      image.src = objectUrl;
    });
  }

  function initPlayerManagement() {
    const panel = $("#playerManagement");
    if (!panel) return;
    const searchInput = $("#playerSearch");
    const teamFilter = $("#playerTeamFilter");
    const addButton = $("#toggleAddPlayer");
    const addForm = $("#addPlayerForm");
    const cancelButton = $("#cancelAddPlayer");
    const results = $("#playerResults");
    const count = $("#playerCount");
    const formMessage = $("#playerFormMessage");
    const managementMessage = $("#playerManagementMessage");
    const saveButton = $("#saveNewPlayer");
    const imageInput = $("#newPlayerImage");
    const imagePreview = $("#newPlayerImagePreview");
    const imagePreviewImg = $("#newPlayerImagePreviewImg");
    const imagePreviewText = $("#newPlayerImagePreviewText");
    const transferTeams = [
      ["free-agent","Free Agent"],
      ["atlanta-hawks","Atlanta Hawks"],["boston-celtics","Boston Celtics"],
      ["chicago-bulls","Chicago Bulls"],["cleveland-cavaliers","Cleveland Cavaliers"],
      ["dallas-mavericks","Dallas Mavericks"],["denver-nuggets","Denver Nuggets"],
      ["golden-state-warriors","Golden State Warriors"],["houston-rockets","Houston Rockets"],
      ["indiana-pacers","Indiana Pacers"],["los-angeles-lakers","Los Angeles Lakers"],
      ["miami-heat","Miami Heat"],["minnesota-timberwolves","Minnesota Timberwolves"],
      ["new-york-knicks","New York Knicks"],["orlando-magic","Orlando Magic"],
      ["philadelphia-76ers","Philadelphia 76ers"],["phoenix-suns","Phoenix Suns"]
    ];
    const optionsFor = selected => transferTeams.map(([value,label]) =>
      '<option value="' + esc(value) + '"' + (selected === value ? " selected" : "") + ">" + esc(label) + "</option>"
    ).join("");
    let preparedImageData = "";
    let imageReady = Promise.resolve("");
    let requestNumber = 0;
    let debounce = null;

    const showFormMessage = (text,type) => {
      if (!formMessage) return;
      formMessage.hidden = false;
      formMessage.textContent = text;
      formMessage.dataset.status = type || "info";
    };
    const showManagementMessage = (text,type) => {
      if (!managementMessage) return;
      managementMessage.hidden = false;
      managementMessage.textContent = text;
      managementMessage.dataset.status = type || "info";
    };
    const search = async () => {
      const current = ++requestNumber;
      if (results) results.innerHTML = '<div class="player-empty">Searching player database…</div>';
      const params = new URLSearchParams();
      const query = searchInput?.value.trim() || "";
      const team = teamFilter?.value || "";
      if (query) params.set("q",query);
      if (team) params.set("team",team);
      try {
        const data = await api("/api/commissioner/players" + (params.size ? "?" + params.toString() : ""));
        if (current !== requestNumber) return;
        if (count) count.textContent = data.total + " PLAYERS";
        const players = data.players || [];
        if (!results) return;
        results.innerHTML = players.length ? players.map(player => {
          const selectedTeam = player.team_id || "free-agent";
          const source = String(player.id).startsWith("manual:") ? "MANUAL" : "IMPORTED";
          return '<div class="player-row"><div class="player-row-main">' +
            (player.image_data ? '<img class="player-avatar" src="' + esc(player.image_data) + '" alt="" loading="lazy">' :
              '<span class="player-avatar-fallback">' + esc((player.display_name || "?").slice(0,1).toUpperCase()) + '</span>') +
            '<div class="player-text"><div class="player-name">' + esc(player.display_name) + '</div>' +
            '<div class="player-meta">' + esc(player.team_name || "Free Agent") + ' · ' + esc(player.position || "Position not set") +
            (player.jersey_number !== null && player.jersey_number !== "" ? ' · #' + esc(player.jersey_number) : '') +
            '</div><span class="player-source">' + source + '</span></div></div>' +
            '<div class="player-transfer"><select class="player-team-select" aria-label="New team for ' + esc(player.display_name) + '">' +
            optionsFor(selectedTeam) + '</select><button class="secondary" type="button" data-transfer-player="' + esc(player.id) + '">SAVE TEAM</button>' +
            (source === "MANUAL" ? '<button class="danger" type="button" data-delete-player="' + esc(player.id) + '">DELETE</button>' : '') +
            '</div></div>';
        }).join("") : '<div class="player-empty">' + (query || team ? "No matching players found." : "No players have been added yet. Use ADD NEW PLAYER to create the first record.") + '</div>';
        if (data.total > players.length) {
          results.insertAdjacentHTML("beforeend",'<div class="player-empty">Showing the first ' + players.length + ' of ' + data.total + ' matches. Refine your search to narrow the list.</div>');
        }
      } catch (error) {
        if (current === requestNumber && results) results.innerHTML = '<div class="player-empty">Could not load players: ' + esc(error.message) + '</div>';
      }
    };

    if (searchInput) searchInput.addEventListener("input",() => {
      clearTimeout(debounce);
      debounce = setTimeout(search,220);
    });
    if (teamFilter) teamFilter.addEventListener("change",search);
    if (results) results.addEventListener("click",async event => {
      const deleteButton = event.target.closest("[data-delete-player]");
      if (deleteButton) {
        const playerId = deleteButton.dataset.deletePlayer;
        const row = deleteButton.closest(".player-row");
        const playerName = row?.querySelector(".player-name")?.textContent || "this manually added player";
        if (!playerId || !window.confirm('Delete "' + playerName + '" from the ABL player database? This cannot be undone.')) return;
        deleteButton.disabled = true;
        deleteButton.textContent = "DELETING…";
        try {
          const data = await api("/api/commissioner/players?id=" + encodeURIComponent(playerId),{method:"DELETE"});
          showManagementMessage(data.message || "Player deleted.","success");
          await search();
        } catch (error) {
          showManagementMessage(error.message,"error");
          deleteButton.disabled = false;
          deleteButton.textContent = "DELETE";
        }
        return;
      }
      const button = event.target.closest("[data-transfer-player]");
      if (!button) return;
      const row = button.closest(".player-row");
      const select = row?.querySelector(".player-team-select");
      const playerId = button.dataset.transferPlayer;
      if (!playerId || !select) return;
      button.disabled = true;
      button.textContent = "SAVING…";
      try {
        const data = await api("/api/commissioner/players",{
          method:"PUT",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({id:playerId,teamId:select.value})
        });
        showManagementMessage(data.message || "Player team updated.","success");
        await search();
      } catch (error) {
        showManagementMessage(error.message,"error");
      } finally {
        button.disabled = false;
        button.textContent = "SAVE TEAM";
      }
    });
    if (addButton && addForm) addButton.addEventListener("click",() => {
      addForm.hidden = !addForm.hidden;
      if (!addForm.hidden) $("#newPlayerName")?.focus();
    });
    if (cancelButton && addForm) cancelButton.addEventListener("click",() => {
      addForm.reset(); addForm.hidden = true; preparedImageData = ""; imageReady = Promise.resolve("");
      if (imagePreview) imagePreview.hidden = true;
      if (imagePreviewImg) imagePreviewImg.removeAttribute("src");
      if (formMessage) formMessage.hidden = true;
    });
    if (imageInput) imageInput.addEventListener("change",() => {
      const file = imageInput.files?.[0]; preparedImageData = "";
      if (!file) { imageReady = Promise.resolve(""); if (imagePreview) imagePreview.hidden = true; return; }
      if (imagePreviewText) imagePreviewText.textContent = "Preparing photo…";
      if (imagePreview) imagePreview.hidden = false;
      imageReady = makePlayerImageData(file).then(data => {
        preparedImageData = data;
        if (imagePreviewImg) imagePreviewImg.src = data;
        if (imagePreviewText) imagePreviewText.textContent = "Photo ready · resized thumbnail";
        return data;
      }).catch(error => {
        if (imagePreview) imagePreview.hidden = true;
        showFormMessage(error.message,"error");
        return "";
      });
    });
    if (addForm) addForm.addEventListener("submit",async event => {
      event.preventDefault();
      const payload = {
        displayName:$("#newPlayerName")?.value || "",
        teamId:$("#newPlayerTeam")?.value || "",
        position:$("#newPlayerPosition")?.value || "",
        jerseyNumber:$("#newPlayerNumber")?.value || "",
        imageData:preparedImageData
      };
      if (saveButton) { saveButton.disabled = true; saveButton.textContent = "SAVING…"; }
      try {
        if (imageInput?.files?.length) { await imageReady; if (!preparedImageData) throw new Error("The selected player image could not be prepared. Choose another photo."); }
        payload.imageData = preparedImageData;
        const data = await api("/api/commissioner/players",{
          method:"POST",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify(payload)
        });
        showFormMessage(data.message || "Player added.", "success");
        addForm.reset(); preparedImageData = ""; imageReady = Promise.resolve("");
        if (imagePreview) imagePreview.hidden = true;
        if (imagePreviewImg) imagePreviewImg.removeAttribute("src");
        await search();
      } catch (error) {
        showFormMessage(error.message,"error");
      } finally {
        if (saveButton) { saveButton.disabled = false; saveButton.textContent = "SAVE PLAYER"; }
      }
    });
    search();
  }
  async function loadCommissioner() {
    const form = $("#importForm");
    if (!form) return;
    const message = $("#importMessage");
    const submit = $("#importSubmit");
    const input = $("#seasonFile");
    let importsEnabled = false;
    const status = $("#importStatus");
    const say = (text, type) => {
      if (!message) return;
      message.hidden = false;
      message.textContent = text;
      message.dataset.status = type || "info";
    };
    const update = async () => {
      const data = await api("/api/commissioner/status");
      importsEnabled = data.importEnabled === true;
      if (input) input.disabled = !importsEnabled;
      if (submit) { submit.disabled = !importsEnabled; submit.textContent = importsEnabled ? "VALIDATE & PUBLISH SEASON FILE" : "IMPORT LOCKED · REAL SAVE TEST REQUIRED"; }
      if (!importsEnabled) say("Season imports are locked until the parser is verified against a real ABL Hoop Land save. The public website and dashboard remain available; no upload will be published yet.","info");
      const cards = {
        publishedGames:data.games,
        rosterPlayers:data.players,
        importCount:data.imports,
        seasonDay:data.state ? "DAY " + data.state.current_day : "—"
      };
      for (const [id,value] of Object.entries(cards)) {
        const el = $("#" + id);
        if (el) el.textContent = value;
      }
      if (status) status.textContent = data.state ? "ACTIVE · " + data.state.league_name : "WAITING FOR FIRST VALID IMPORT";
      const history = $("#importHistory");
      if (history) history.innerHTML = data.history.length ? data.history.map(item =>
        '<div class="item"><span>' + esc(item.file_name) + '<small style="display:block;color:#777">Day ' + esc(item.season_day) +
        ' · ' + esc(item.imported_at) + '</small></span><span class="status">' + esc(item.games_added) + ' new / ' +
        esc(item.games_updated) + ' corrected</span></div>'
      ).join("") : '<div class="empty">No season files have been imported yet.</div>';
    };
    try { await update(); }
    catch (error) { say("Dashboard data could not load: " + error.message,"error"); }

    initPlayerManagement();

    if (input) input.addEventListener("change", () => {
      const file = input.files?.[0];
      const preview = $("#filePreview");
      if (!preview) return;
      preview.hidden = !file;
      preview.textContent = file ? file.name + " · " + file.size.toLocaleString() + " bytes" : "";
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const file = input?.files?.[0];
      if (!importsEnabled) { say("Season imports are locked until a real Hoop Land save has been tested.","error"); return; }
      if (!file) { say("Choose a Hoop Land save file first.","error"); return; }
      submit.disabled = true;
      submit.textContent = "VALIDATING…";
      say("Reading the season file. Nothing is published until every validation check passes.","info");
      try {
        const formData = new FormData();
        formData.append("file",file,file.name);
        const data = await api("/api/commissioner/import",{method:"POST",body:formData});
        say(data.message + " Day " + data.seasonDay + ". " + data.gamesAdded + " new games; " +
          data.gamesUpdated + " corrected games; " + data.playerBoxScores + " player box scores.","success");
        form.reset();
        const preview = $("#filePreview");
        if (preview) { preview.hidden=true; preview.textContent=""; }
        await update();
      } catch (error) {
        const payload = error.payload || {};
        say(payload.status === "duplicate" ? payload.message : error.message,"error");
      } finally {
        submit.disabled = !importsEnabled;
        submit.textContent = importsEnabled ? "VALIDATE & PUBLISH SEASON FILE" : "IMPORT LOCKED · REAL SAVE TEST REQUIRED";
      }
    });
  }

  function initPublicPlayerSearch() {
    if (location.pathname.toLowerCase().endsWith("/commissioner.html")) return;
    const nav = document.querySelector("header nav, .main-nav");
    if (!nav || document.getElementById("ablPlayerSearch")) return;
    const host = document.createElement("div");
    host.id = "ablPlayerSearch";
    host.className = "abl-player-search";
    host.innerHTML = '<label class="abl-search-label" for="ablPlayerQuery">SEARCH PLAYERS</label><input id="ablPlayerQuery" type="search" placeholder="Search player name…" autocomplete="off" maxlength="80"><div id="ablPlayerResults" class="abl-player-results" hidden></div>';
    nav.insertAdjacentElement("afterend",host);
    const style = document.createElement("style");
    style.textContent = '#ablPlayerSearch{position:relative;display:flex;align-items:center;gap:8px;margin:8px 0 8px auto;max-width:330px;z-index:30}#ablPlayerSearch .abl-search-label{font-size:9px;letter-spacing:1px;color:#aaa;font-weight:800;white-space:nowrap}#ablPlayerQuery{width:190px;min-width:0;background:#111;border:1px solid #383838;color:#fff;padding:10px 11px;border-radius:3px;font:12px Arial,sans-serif}#ablPlayerQuery:focus{outline:1px solid #f28b32;border-color:#f28b32}#ablPlayerResults{position:absolute;top:calc(100% + 6px);right:0;width:min(340px,90vw);max-height:360px;overflow:auto;background:#111;border:1px solid #393939;box-shadow:0 12px 28px #000b}#ablPlayerResults[hidden]{display:none}.abl-player-result{display:flex;align-items:center;gap:10px;padding:10px;border-bottom:1px solid #292929;color:#fff;text-decoration:none}.abl-player-result:hover{background:#202020}.abl-player-result img,.abl-player-result .fallback{width:38px;height:38px;flex:0 0 38px;object-fit:cover;border-radius:3px;background:#222}.abl-player-result .fallback{display:grid;place-items:center;font-weight:900;color:#aaa}.abl-player-result small{display:block;color:#999;font-size:10px;margin-top:3px}.abl-player-empty{padding:12px;color:#aaa;font-size:12px}@media(max-width:700px){#ablPlayerSearch{order:4;width:100%;max-width:none;margin:4px 0 10px}#ablPlayerQuery{width:100%;flex:1}#ablPlayerResults{left:0;right:auto;width:100%}}';
    document.head.appendChild(style);
    const input = host.querySelector("#ablPlayerQuery");
    const results = host.querySelector("#ablPlayerResults");
    let timer = null, request = 0;
    input.addEventListener("input",()=>{
      clearTimeout(timer);
      const query = input.value.trim();
      if (query.length < 2) { results.hidden=true; results.innerHTML=""; return; }
      timer = setTimeout(async()=>{
        const current = ++request;
        results.hidden=false;
        results.innerHTML='<div class="abl-player-empty">Searching…</div>';
        try {
          const data = await api("/api/public/players?q="+encodeURIComponent(query));
          if (current !== request) return;
          const players = data.players || [];
          results.innerHTML = players.length ? players.map(player=>{
            const opening = player.team_id
              ? '<a class="abl-player-result" href="team.html?team='+encodeURIComponent(player.team_name)+'#roster">'
              : '<div class="abl-player-result">';
            const closing = player.team_id ? '</a>' : '</div>';
            return opening+
              (player.image_data ? '<img src="'+esc(player.image_data)+'" alt="" loading="lazy">' :
                '<span class="fallback">'+esc((player.display_name||"?").slice(0,1).toUpperCase())+'</span>')+
              '<span><b>'+esc(player.display_name)+'</b><small>'+esc(player.team_name||"Free Agent")+' · '+esc(player.position||"Position not set")+
              (player.jersey_number!==null && player.jersey_number!=="" ? ' · #'+esc(player.jersey_number) : '')+'</small></span>'+closing;
          }).join("") : '<div class="abl-player-empty">No matching players found.</div>';
        } catch(error) {
          if(current===request) results.innerHTML='<div class="abl-player-empty">Search unavailable. Please try again.</div>';
        }
      },220);
    });
    document.addEventListener("click",event=>{if(!host.contains(event.target))results.hidden=true;});
    input.addEventListener("focus",()=>{if(results.innerHTML)results.hidden=false;});
  }

  document.addEventListener("DOMContentLoaded", () => {
    const path = location.pathname.toLowerCase();
    initPublicPlayerSearch();
    if (path.endsWith("/index.html") || path === "/") loadHome();
    if (path.endsWith("/standings.html")) loadStandings();
    if (path.endsWith("/schedule.html")) loadSchedule();
    if (path.endsWith("/stats.html")) {
      loadStats("pts");
      $$("#categoryList [data-stat]").forEach(button => button.addEventListener("click",()=>loadStats(button.dataset.stat)));
    }
    if (path.endsWith("/team.html")) loadTeam();
    if (path.endsWith("/commissioner.html")) loadCommissioner();
  });
})();
