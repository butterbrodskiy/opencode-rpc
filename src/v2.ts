import type { Plugin } from "@opencode/plugin";
import { Presence, PresenceGate, debugLog, type DiscordRpcOptions } from "./presence.js";
import { Definition as PresenceRpc, PLUGIN_ID } from "./tui-rpc.js";

export const pluginId = PLUGIN_ID;

const DEFAULT_IDLE_MINUTES = 15;
const DEFAULT_RESET_HOURS = 4;
const CLIENT_TTL_MS = 30_000;
const CLIENT_LOSS_GRACE_MS = 5_000;
const ENABLED_KEY = "enabled";
const ENABLED_SYNC_MS = 2_000; // daemon keeps one plugin instance per location, each re-reads the shared flag at this rate

export function createV2Plugin() {
  return {
    id: pluginId,
    async setup(ctx: Plugin.Context) {
      const options = (ctx.options ?? {}) as DiscordRpcOptions;
      const presence = new Presence(options, ctx.location?.directory ?? "");
      const gate = new PresenceGate({
        idleMs: positive(options.idleMinutes, DEFAULT_IDLE_MINUTES) * 60_000,
        resetMs: positive(options.resetHours, DEFAULT_RESET_HOURS) * 3_600_000,
        clientTtlMs: CLIENT_TTL_MS,
        lossGraceMs: CLIENT_LOSS_GRACE_MS,
      });
      presence.attachGate(gate);
      presence.start();

      const stored = await ctx.storage.get(ENABLED_KEY).catch(() => undefined);
      gate.setEnabled(stored !== false);

      const syncEnabled = setInterval(async () => {
        const current = await ctx.storage.get(ENABLED_KEY).catch(() => undefined);
        if (typeof current === "boolean" && current !== gate.isEnabled()) gate.setEnabled(current);
      }, ENABLED_SYNC_MS);
      syncEnabled.unref?.();

      const registration = await ctx.rpc.register(PresenceRpc, {
        ping: async (input) => {
          const id = clientID(input);
          if (id) gate.ping(id, activity(input));
          return { ok: id !== null };
        },

        detach: async (input) => {
          const id = clientID(input);
          if (id) gate.detach(id);
          return { ok: id !== null };
        },

        toggle: async () => {
          const enabled = gate.setEnabled(!gate.isEnabled());
          if (enabled) gate.markActivity();
          await ctx.storage.set(ENABLED_KEY, enabled).catch(() => {});
          return { enabled };
        },
      });

      const controller = new AbortController();

      async function inspect(sessionID: string): Promise<void> {
        try {
          const info = await ctx.session.get({ sessionID });
          if (!info) return;
          presence.rememberSession(info.id, info.parentID);
          if (info.location?.directory) presence.setProjectDir(info.location.directory);
          if (info.model) presence.setModel({ providerID: info.model.providerID, modelID: info.model.id });
        } catch {
          // session may not be readable yet
        }
      }

      void (async () => {
        try {
          for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
            if (!event.type.startsWith("rpc.")) gate.markActivity();

            switch (event.type) {
              case "session.created": {
                const data = event.data;
                debugLog({ type: "session.created", sessionID: data.sessionID, parentID: data.parentID });
                presence.rememberSession(data.sessionID, data.parentID);
                presence.setCurrentSession(data.sessionID, data.location?.directory);
                if (data.model) {
                  presence.setModel({ providerID: data.model.providerID, modelID: data.model.id });
                }
                break;
              }

              case "session.deleted": {
                debugLog({ type: "session.deleted", sessionID: event.data.sessionID });
                presence.forgetSession(event.data.sessionID);
                break;
              }

              case "session.viewed": {
                presence.setCurrentSession(event.data.sessionID);
                void inspect(event.data.sessionID);
                break;
              }

              case "session.model.selected": {
                const data = event.data;
                presence.setModel({ providerID: data.model.providerID, modelID: data.model.id });
                break;
              }

              case "session.usage.updated": {
                const data = event.data;
                presence.setCurrentSession(data.sessionID);
                presence.setUsage(data.sessionID, {
                  tokensInput: data.tokens.input,
                  tokensOutput: data.tokens.output + data.tokens.reasoning,
                  cost: data.cost,
                });
                break;
              }
            }
          }
        } catch {
          // the subscription ends when the plugin unloads
        }
      })();

      return async () => {
        clearInterval(syncEnabled);
        controller.abort();
        await registration.dispose().catch(() => {});
        presence.dispose();
      };
    },
  };
}

function positive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function clientID(input: unknown): string | null {
  const id = (input as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" && id.length > 0 && id.length <= 128 ? id : null;
}

function activity(input: unknown): boolean {
  return (input as { activity?: unknown } | null | undefined)?.activity === true;
}
