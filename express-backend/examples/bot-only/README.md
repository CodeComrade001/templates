# Bot only

```bash
npm run example:bot-only               # chat with the bot in your terminal (/help, /slug Hello, /report 1 2 3)
npm run example:bot-only -- --smoke    # scripted check with the mock provider
```

Needs `src/core`, `src/application`, `src/infrastructure`, `src/modules`, `src/workers` and `src/transports/bot`.
Express is never imported and no port is opened. To use Telegram: `TRANSPORTS=bot BOT_PROVIDER=telegram TELEGRAM_BOT_TOKEN=... npm run dev`.
