# Server only

```bash
npm run example:server-only            # listens on :3000
npm run example:server-only -- --smoke # scripted check, exits 0/1
```

Needs: `src/core`, `src/application`, `src/infrastructure` (the pieces you pass), `src/modules`, `src/workers`
and `src/transports/server`. The bot transport is never imported (`transports: { server: true, bot: false }`).
