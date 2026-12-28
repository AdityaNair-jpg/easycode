type RunningAgent = { sessionId: string; stop: () => void };

const runningAgents = new Map<string, RunningAgent>();

export function registerAgent(agentId: string, agent: RunningAgent) {
  runningAgents.set(agentId, agent);
};

export function unregisterAgent(agentId: string) {
  runningAgents.delete(agentId);
};

// Returns false when that agent isn't running in that session
export function stopAgent(sessionId: string, agentId: string): boolean {
  const agent = runningAgents.get(agentId);
  if (!agent || agent.sessionId !== sessionId) return false;

  agent.stop();
  return true;
};
