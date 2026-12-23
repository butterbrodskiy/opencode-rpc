import type { Context } from "@opencode/plugin/tui/context";
import { randomUUID } from "node:crypto";
import { PLUGIN_ID, RpcMethod } from "./tui-rpc.js";

const HEARTBEAT_MS = 10_000;

// OpenCode 1 runs the server inside the TUI process, so the presence dies with the UI and this is a no-op.
const v1Tui = async () => {};

export default {
  id: PLUGIN_ID,

  setup(context: Context) {
    const clientId = randomUUID();
    let stopped = false;

    const call = (method: string, input: Record<string, boolean | string>) => {
      try {
        const directory = context.location?.directory;
        return context.client.rpc.call({
          rpcID: PLUGIN_ID,
          method,
          input,
          ...(directory ? { location: { directory } } : {}),
        });
      } catch {
        return Promise.reject(new Error("RPC unavailable"));
      }
    };

    const beat = (activity: boolean) => {
      if (stopped) return;
      void call(RpcMethod.ping, { id: clientId, activity }).catch(() => {});
    };

    beat(true);
    const heartbeat = setInterval(() => beat(false), HEARTBEAT_MS);
    heartbeat.unref?.();

    const toggle = async () => {
      try {
        const result = await call(RpcMethod.toggle, {});
        const enabled = (result?.output as { enabled?: unknown } | null | undefined)?.enabled === true;
        context.ui.toast.show({
          title: "Discord Rich Presence",
          message: enabled ? "Enabled" : "Disabled",
          variant: enabled ? "success" : "warning",
        });
      } catch {
        context.ui.toast.show({
          title: "Discord Rich Presence",
          message: "Could not reach the plugin",
          variant: "error",
        });
      }
    };

    context.ui.slot({
      append: "app",
      render() {
        context.keymap.layer(() => ({
          mode: "global",
          commands: [
            {
              id: "opencode-rpc.toggle",
              title: "Toggle Discord Rich Presence",
              group: "System",
              slash: { name: "rpc", arguments: true },
              palette: true,
              run() {
                void toggle();
              },
            },
          ],
        }));
        return null;
      },
    });

    return async () => {
      stopped = true;
      clearInterval(heartbeat);
      await call(RpcMethod.detach, { id: clientId }).catch(() => {});
    };
  },

  tui: v1Tui,
};
