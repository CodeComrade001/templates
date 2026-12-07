# Server + bot

```bash
npm run example:server-and-bot
npm run example:server-and-bot -- --smoke
```

One `createApplication()` call, one DI container: the HTTP routes and the bot commands resolve the same
`USER_SERVICE`, the same database and the same worker runtime.
