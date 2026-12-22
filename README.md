# Formline

Formline is a simplified, document-style form builder inspired by [Tally](https://tally.so). The goal is a minimal, fast interface: a white canvas, clear typography and no clutter. The intended workflow is to sign in, build a form, publish it, share the public link and read the responses.

## Status

| Area | State |
| ---- | ----- |
| Platform: Express API, PostgreSQL schema and migrations, Docker image, CI | Implemented |
| Demo data: idempotent seed with a demo account and two published forms | Implemented |
| Authentication: register, login, logout, server-side sessions, rate limits, Login and Register pages, protected dashboard shell | Implemented |
| Form builder and forms API | Planned |
| Public form page, submissions, responses table and CSV export | Planned |

The dashboard is an empty shell until the form builder lands.

## Live demo

Live: https://formline-2fz9.onrender.com

Demo account: `demo@formline.app` / `FormlineDemo2026!` (a public sandbox account). On the sign-in page, **Use Demo Account** fills these in.

The app runs on Render's free plan. After 15 minutes without traffic the service sleeps, so the first request can take about a minute. The free database is temporary and may be recreated.

## How it works

- One container. Express serves the JSON API under `/api` and the built Angular app from the same origin, so production needs no CORS.
- PostgreSQL 16 through Prisma. Sessions are stored in the database and sent in an `HttpOnly` cookie (`__Host-` prefixed and `Secure` in production). Passwords are hashed with Argon2id.
- Authentication API request payloads are validated with Zod. Login and registration are rate limited.
- Angular 22 (standalone components and signals) with Tailwind CSS for the client.

Product requirements, data model and locked decisions are in [SPEC.md](SPEC.md). Design notes and verification records are in [docs/](docs/).

## Run locally with Docker

Requirements: Docker, Node.js `26.15.1`, npm. Run the commands from the repository root unless noted.

1. Create the local environment file and start the database:

   ```powershell
   Copy-Item .env.example .env
   docker compose up -d db
   ```

2. Apply the migrations and create the demo data (from `server/`):

   ```powershell
   cd server
   npm ci
   npx prisma migrate deploy
   npm run seed
   cd ..
   ```

   The seed creates the demo account and two published forms. Its credentials are the public sandbox credentials listed in [SECURITY.md](SECURITY.md).

3. Build and start the app:

   ```powershell
   docker compose up -d --build app
   ```

4. Open <http://localhost:3000>. Use `localhost`, not `127.0.0.1`: the origin check compares against `CLIENT_ORIGIN` exactly, so `127.0.0.1` receives `403` by design.

Stop everything with `docker compose down`. Add `-v` to also delete the local database volume.

## Tests and checks

Server tests run against a disposable database named `formline_test` (see `TEST_DATABASE_URL` in `.env.example`; the root `.env` from the setup above is required). The test run does not create or migrate that database, so do both once while the `db` container is running (the second command is from `server/`):

```powershell
docker compose exec -T db psql -U formline -d formline -c "CREATE DATABASE formline_test"
cd server
$env:DATABASE_URL = "postgresql://formline:formline@localhost:5432/formline_test"
$migrationExit = 1
try {
  npx prisma migrate deploy
  $migrationExit = $LASTEXITCODE
} finally {
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
}
if ($migrationExit -ne 0) { throw "Test database migration failed (exit code $migrationExit). Do not run the tests." }
```

Server, from `server/` (`typecheck`, `build` and `test` run `prisma generate` themselves):

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Client, from `client/`:

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

The detailed verification checklist is in [docs/ai/M1-verification.md](docs/ai/M1-verification.md).

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability and for the rules of the shared demo account.

## License

[MIT](LICENSE)
