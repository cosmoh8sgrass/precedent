/**
 * Who is behind an action call: the Precedent agent in Rovo, or an outside agent over MCP.
 * Rovo names the agent on every call it makes; a call that came in over MCP has no agent to name.
 */
export function callerOf(payload) {
  return payload?.context?.agentId ? 'agent' : 'mcp';
}
