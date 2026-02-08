# grammy-message-queue

[![npm version](https://img.shields.io/npm/v/grammy-message-queue?style=flat-square)](https://www.npmjs.com/package/grammy-message-queue)
[![npm downloads](https://img.shields.io/npm/dm/grammy-message-queue?style=flat-square)](https://www.npmjs.com/package/grammy-message-queue)

Reliable sequential message delivery queue for Telegram bots built with
**grammy**.

-   Preserves message order
-   Automatic Telegram 429 rate limit handling
-   Supports `retry_after`
-   Separate send & edit queues
-   ESM + CommonJS compatible
-   Node.js \>= 16

------------------------------------------------------------------------

## Installation

``` bash
npm install grammy-message-queue
npm install grammy
```

------------------------------------------------------------------------

## Usage (ESM)

``` ts
import { Bot } from "grammy";
import { TelegramQueue } from "grammy-message-queue";

const bot = new Bot(process.env.BOT_TOKEN!);
const queue = new TelegramQueue(bot.api);

await queue.sendMessage(123456789, "<b>Hello from queue</b>");
```

------------------------------------------------------------------------

## Usage (CommonJS)

``` js
const { Bot } = require("grammy");
const { TelegramQueue } = require("grammy-message-queue");

const bot = new Bot(process.env.BOT_TOKEN);
const queue = new TelegramQueue(bot.api);

queue.sendMessage(123456789, "<b>Hello from queue</b>");
```

------------------------------------------------------------------------

## API

### new TelegramQueue(api: Api)

Creates a new transport-safe queue instance.

### sendMessage(chatId, text, buttons?)

Sequential queued send.

Returns:

``` ts
Promise<number>
```

### editMessage(chatId, msgId, text, buttons?)

Queued edit.

Returns:

``` ts
Promise<boolean>
```

### sendSingleMessage(...)

Immediate send without queue.

### sendSinglePhoto(...)

Immediate photo send.

### editSingleMessage(...)

Immediate edit.

------------------------------------------------------------------------

## Build

``` bash
npm run build
```

------------------------------------------------------------------------

## Publish

``` bash
npm pack
npm publish --access public
```
