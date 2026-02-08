import { Api, GrammyError, InputFile } from "grammy";
import type { InlineKeyboard } from "grammy";
import type { Chat, Message } from "grammy/types";

/**
 * Internal queue item representing a pending send operation.
 */
export type SendQueueItem = {
    chatId: number | string;
    text: string;
    buttons: InlineKeyboard | undefined;
    messageId: string;
    resolve: (value: number) => void;
    reject: (reason?: any) => void;
};

/**
 * Internal queue item representing a pending edit operation.
 */
export type EditQueueItem = {
    chatId: number | string;
    msgId: number;
    text: string;
    buttons: InlineKeyboard | undefined;
    editId: string;
    resolve: (value: boolean) => void;
    reject: (reason?: any) => void;
};

/**
 * Utility function to delay execution.
 */
export const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Applies default Telegram API options.
 */
export function applyDefaults(method: string, payload: any): void {
    if (!payload || typeof payload !== "object") {
        return;
    }

    if (!payload.parse_mode) {
        payload.parse_mode = "HTML";
    }

    if (
        (method === "sendMessage" || method === "editMessageText") &&
        !payload.link_preview_options
    ) {
        payload.link_preview_options = { is_disabled: true };
    }
}

/**
 * TelegramQueue
 *
 * Sequential and rate-limit-safe outgoing message queue
 * for Telegram bots built with grammy.
 */
export class TelegramQueue {
    private api: Api;
    private botId: string = "unnamedbot";

    private sendQueue: SendQueueItem[] = [];
    private isProcessingSendQueue = false;
    private pendingSendMessages = new Map<string, Promise<number>>();

    private editQueue: EditQueueItem[] = [];
    private isProcessingEditQueue = false;
    private pendingEditMessages = new Map<string, Promise<boolean>>();

    constructor(api: Api) {
        this.api = api;
        this.setupApiMiddleware();

        this.api
            .getMe()
            .then((me) => {
                this.botId = me.username?.toLowerCase() || "unnamedbot";
            })
            .catch(() => {
                // Silent failure
            });
    }

    private setupApiMiddleware(): void {
        this.api.config.use((prev, method, payload) => {
            applyDefaults(method, payload);
            return prev(method, payload);
        });
    }

    async sendMessage(
        chatId: number | string,
        text: string,
        buttons?: InlineKeyboard
    ) {
        return this.enqueueSendMessage(chatId, text, buttons);
    }

    private async enqueueSendMessage(
        chatId: number | string,
        text: string,
        buttons: InlineKeyboard | undefined
    ): Promise<number> {
        if (text.length > 4096) {
            throw new Error("Message too long");
        }

        const messageId = `${chatId}_${Date.now()}_${Math.random()}`;

        let resolve!: (v: number) => void;
        let reject!: (e: any) => void;

        const promise = new Promise<number>((res, rej) => {
            resolve = res;
            reject = rej;
        });

        this.sendQueue.push({
            chatId,
            text,
            buttons,
            messageId,
            resolve,
            reject,
        });

        this.pendingSendMessages.set(messageId, promise);

        if (!this.isProcessingSendQueue) {
            this.processSendQueue().catch(() => {
                // Critical failure in queue processor
                console.error("TelegramQueue send processor crashed");
            });
        }

        return promise;
    }

    private async processSendQueue() {
        if (this.isProcessingSendQueue) return;
        this.isProcessingSendQueue = true;

        while (this.sendQueue.length > 0) {
            const item = this.sendQueue[0];

            try {
                const msg = await this.api.sendMessage(
                    item.chatId,
                    item.text,
                    item.buttons ? { reply_markup: item.buttons } : {}
                );

                this.sendQueue.shift();
                this.pendingSendMessages.delete(item.messageId);
                item.resolve(msg.message_id);

                await sleep(200);
            } catch (err) {
                const action = this.handleError(err, item.chatId);

                if (action.retrySending) {
                    await sleep(action.retryAfter * 1000);
                    continue;
                }

                if (action.removeMessage) {
                    this.sendQueue.shift();
                    this.pendingSendMessages.delete(item.messageId);
                    item.reject(err);
                }
            }
        }

        this.isProcessingSendQueue = false;
    }

    async editMessage(
        chatId: number | string,
        msgId: number,
        text: string,
        buttons?: InlineKeyboard
    ): Promise<boolean> {
        return this.enqueueEditMessage(chatId, msgId, text, buttons);
    }

    private async enqueueEditMessage(
        chatId: number | string,
        msgId: number,
        text: string,
        buttons: InlineKeyboard | undefined
    ): Promise<boolean> {
        if (text.length > 4096) {
            throw new Error("Message too long");
        }

        const editId = `${chatId}_${msgId}_${Date.now()}`;

        let resolve!: (v: boolean) => void;
        let reject!: (e: any) => void;

        const promise = new Promise<boolean>((res, rej) => {
            resolve = res;
            reject = rej;
        });

        this.editQueue.push({
            chatId,
            msgId,
            text,
            buttons,
            editId,
            resolve,
            reject,
        });

        this.pendingEditMessages.set(editId, promise);

        if (!this.isProcessingEditQueue) {
            this.processEditQueue().catch(() => {
                console.error("TelegramQueue edit processor crashed");
            });
        }

        return promise;
    }

    private async processEditQueue() {
        if (this.isProcessingEditQueue) return;
        this.isProcessingEditQueue = true;

        while (this.editQueue.length > 0) {
            const item = this.editQueue[0];

            try {
                await this.api.editMessageText(
                    item.chatId,
                    item.msgId,
                    item.text,
                    item.buttons ? { reply_markup: item.buttons } : {}
                );

                this.editQueue.shift();
                this.pendingEditMessages.delete(item.editId);
                item.resolve(true);

                await sleep(200);
            } catch (err) {
                const action = this.handleError(err, item.chatId);

                if (action.retrySending) {
                    await sleep(action.retryAfter * 1000);
                    continue;
                }

                if (action.removeMessage) {
                    this.editQueue.shift();
                    this.pendingEditMessages.delete(item.editId);
                    item.reject(err);
                }
            }
        }

        this.isProcessingEditQueue = false;
    }

    async sendSingleMessage(
        chatId: number | string,
        text: string,
        buttons?: InlineKeyboard
    ): Promise<number | null> {
        if (text.length > 4096) return null;

        try {
            const msg = await this.api.sendMessage(
                chatId,
                text,
                buttons ? { reply_markup: buttons } : {}
            );

            return msg.message_id;
        } catch (err) {
            this.handleError(err, chatId);
            return null;
        }
    }

    async sendSinglePhoto(
        chatId: number | string,
        text: string,
        photo: Buffer,
        buttons?: InlineKeyboard
    ): Promise<number | null> {
        if (text.length > 2048) return null;

        try {
            const file = new InputFile(photo, "photo.png");

            const msg = await this.api.sendPhoto(chatId, file, {
                caption: text,
                ...(buttons ? { reply_markup: buttons } : {}),
            });

            return msg.message_id;
        } catch (err) {
            this.handleError(err, chatId);
            return null;
        }
    }

    async editSingleMessage(
        chatId: number | string,
        msgId: number,
        text: string,
        buttons?: InlineKeyboard
    ): Promise<number | null> {
        if (text.length > 4096) return null;

        try {
            await this.api.editMessageText(
                chatId,
                msgId,
                text,
                buttons ? { reply_markup: buttons } : {}
            );

            return msgId;
        } catch (err) {
            this.handleError(err, chatId);
            return null;
        }
    }

    private handleError(error: any, chatId: number | string) {
        const result = {
            removeMessage: true,
            removeUser: false,
            retrySending: false,
            retryAfter: 1,
        };

        if (!(error instanceof GrammyError)) {
            console.error(
                `TelegramQueue unknown error for chat ${chatId}:`,
                error?.message || error
            );
            return result;
        }

        const errorCode = error.error_code;
        const description = error.description || "";

        if (errorCode === 429) {
            result.retryAfter = error.parameters?.retry_after || 1;
            result.removeMessage = false;
            result.retrySending = true;
            return result;
        }

        if (
            description.includes("bot was blocked by the user") ||
            description.includes("chat not found") ||
            description.includes("bot was kicked") ||
            description.includes("user is deactivated")
        ) {
            result.removeUser = true;
            return result;
        }

        if (
            description.includes("message text is invalid") ||
            description.includes("message to edit not found")
        ) {
            return result;
        }

        console.error(
            `TelegramQueue unhandled error for chat ${chatId}: ${errorCode} - ${description}`
        );

        return result;
    }

    parseReceiver(msg: Message) {
        const chat: Chat = msg.chat;

        const name =
            chat.username
                ? "@" + chat.username
                : chat.title || `Chat${chat.id}`;

        return {
            chatId: chat.id,
            botId: this.botId,
            type: chat.type,
            fullname: `${this.botId}|${name}`,
        };
    }
}
