import type { Rpc } from "@opencode/plugin/rpc";

export const PLUGIN_ID = "opencode-rpc";

export const RpcMethod = {
  ping: "ping",
  detach: "detach",
  toggle: "toggle",
} as const;

export const Definition: Rpc.PortableDefinition = {
  id: PLUGIN_ID,
  methods: {
    ping: {
      input: {
        type: "object",
        properties: { id: { type: "string" }, activity: { type: "boolean" } },
        required: ["id"],
      },
      output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
    },
    detach: {
      input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      output: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
    },
    toggle: {
      input: { type: "object", properties: {} },
      output: { type: "object", properties: { enabled: { type: "boolean" } }, required: ["enabled"] },
    },
  },
  events: {},
};
