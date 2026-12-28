# Apex Basketball League Hub

The ABL Hub is a public basketball league site with a private Commissioner console.

## Public website
- Homepage scoreboard, standings preview and player-leader preview.
- 16-team directory and dynamic team profiles.
- Team standings, schedule/results and 12 player stat leaderboards.
- Team standings remain separate from player statistical leaderboards.
- Conference/division alignment remains unpublished until the Commissioner confirms it.
- No GM accounts or news feed are included.

## Commissioner system
- Server-side password login, signed eight-hour sessions, logout and D1-backed login throttling.
- Protected Commissioner dashboard and Commissioner API endpoints.
- Dashboard status, season-file importer and import history.

## Season-file pipeline
The importer expects a Hoop Land Pro League, Commissioner Mode save: leagueType 0, meta.dataType 6, season.mode 1. It accepts raw PRO_LEAGUE_SAVE_FILE JSON or a save-slot ZIP containing that file and Pro box-score/history entries.

The save layout is based on reverse-engineered community documentation. The exact schedule and box-score structure can vary by game build. Synthetic parser tests pass in GitHub Actions, but the parser has not yet been verified against a real ABL season export. Do not treat imports as production-safe until that test is completed.

The first successful import sets the active season identity. Exact duplicate files, wrong-season files and older game days are rejected. Existing game IDs are upserted so corrected scores replace earlier values. Public standings and player leaderboards are calculated from published final games and box scores.

## Database and deployment
The Wrangler config binds the Worker to the Cloudflare D1 database named abl-hub-db. The schema is in migrations/0001_initial.sql. The database was initialized separately during development; the migration file is retained for reproducible setup.

The Worker requires two Cloudflare secrets: COMMISSIONER_PASSWORD and SESSION_SECRET. SESSION_SECRET must be at least 32 characters. Sessions use an HttpOnly, Secure, SameSite=Strict cookie. Failed logins are throttled through D1.

## Checks
- npm test
- npm run check
- npx wrangler@4 deploy --dry-run

The production main deployment is intentionally unchanged until the private login and file parser have passed preview tests.
