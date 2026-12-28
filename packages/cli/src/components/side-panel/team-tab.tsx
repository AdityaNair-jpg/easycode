import { TextAttributes } from "@opentui/core";
import type { AgentRun } from "@easycode/shared";
import { usePanel } from "../../providers/panel";
import { useTheme } from "../../providers/theme";
import { formatTokens, formatToolName, plural } from "../../lib/format";
import { countLines } from "../../lib/parts";
import { cleanOutput } from "../../lib/visible-text";
import { Button } from "../button";
import { Clickable } from "../clickable";
import { LineCounter } from "../line-counter";
import { countEnded } from "../messages/team-card";
import { ProgressBar } from "../progress-bar";
import { StatusIcon } from "../status-icon";
import { AgentActivity } from "../team/agent-activity";
import { AgentTime } from "../team/agent-time";
import { ChangedFiles } from "./changes-tab";
import { TaskList } from "./tasks-tab";

type Props = {
  agents: AgentRun[];
  width: number;
  onStop: (agentId: string) => void;
};

function isGoing({ status }: AgentRun): boolean {
  return status === "waiting" || status === "running";
};

function AgentRow({ agent }: { agent: AgentRun }) {
  const { colors } = useTheme();
  const { show } = usePanel();
  const tasksDone = agent.tasks.filter(({ status }) => status === "done").length;

  return (
    <Clickable fill onClick={() => show("team", agent.id)}>
      {(hovered) => (
        <box width="100%" backgroundColor={hovered ? colors.surface : undefined}>
          <box flexDirection="row" gap={1} width="100%">
            <StatusIcon status={agent.status} color={colors.info} />
            <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
              <text selectable={false} wrapMode="none" truncate attributes={TextAttributes.BOLD}>
                {cleanOutput(agent.name)}
              </text>
            </box>
            {agent.changes.length > 0 ? <LineCounter {...countLines(agent.changes)} /> : null}
            <AgentTime agent={agent} />
          </box>
          <box flexDirection="row" gap={1} width="100%" paddingLeft={2}>
            {agent.tasks.length > 0 ? (
              <ProgressBar value={tasksDone} total={agent.tasks.length} width={6} color={colors.info} />
            ) : null}
            <AgentActivity agent={agent} />
          </box>
        </box>
      )}
    </Clickable>
  );
};

function Heading({ children }: { children: string }) {
  const { colors } = useTheme();
  return <text fg={colors.info}>{children}</text>;
};

function AgentDetails({ agent, width, onStop }: { agent: AgentRun; width: number; onStop: (agentId: string) => void }) {
  const { colors, syntaxStyle } = useTheme();
  const { show } = usePanel();

  return (
    <box width="100%" gap={1}>
      <box flexDirection="row" gap={1} width="100%">
        <Button label="‹ All agents" onClick={() => show("team")} />
        {isGoing(agent) ? <Button label="■ Stop it" color={colors.error} onClick={() => onStop(agent.id)} /> : null}
      </box>
      <box width="100%">
        <box flexDirection="row" gap={1} width="100%">
          <StatusIcon status={agent.status} color={colors.info} />
          <text attributes={TextAttributes.BOLD} flexShrink={1}>{cleanOutput(agent.name)}</text>
          <AgentTime agent={agent} />
        </box>
        <text attributes={TextAttributes.DIM} wrapMode="word">
          {agent.kind === "build" ? "can edit files" : "only reads"} · {formatTokens(agent.tokens)} tokens
        </text>
        {isGoing(agent) ? <AgentActivity agent={agent} /> : null}
      </box>
      {agent.report !== "" ? (
        <box width="100%">
          <Heading>{agent.status === "failed" ? "What went wrong" : "Report"}</Heading>
          {agent.status === "failed" ? (
            <text fg={colors.error} wrapMode="word">{cleanOutput(agent.report)}</text>
          ) : (
            <markdown content={agent.report} syntaxStyle={syntaxStyle} />
          )}
        </box>
      ) : null}
      <box width="100%">
        <Heading>Assignment</Heading>
        <text attributes={TextAttributes.DIM} wrapMode="word">{cleanOutput(agent.assignment)}</text>
      </box>
      {agent.tasks.length > 0 ? (
        <box width="100%">
          <Heading>Tasks</Heading>
          <TaskList tasks={agent.tasks} live={isGoing(agent)} color={colors.info} />
        </box>
      ) : null}
      {agent.changes.length > 0 ? (
        <box width="100%">
          <Heading>Changes</Heading>
          <ChangedFiles changes={agent.changes} width={width} scope={agent.id} />
        </box>
      ) : null}
      {agent.steps.length > 0 ? (
        <box width="100%">
          <Heading>Steps</Heading>
          {agent.steps.map((step) => (
            <box key={step.id} flexDirection="row" gap={1} width="100%">
              <StatusIcon status={step.status} color={colors.info} />
              <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
                <text wrapMode="none" truncate attributes={TextAttributes.DIM}>
                  {cleanOutput(`${formatToolName(step.tool)} ${step.detail}`)}
                </text>
              </box>
            </box>
          ))}
        </box>
      ) : null}
    </box>
  );
};

export function TeamTab({ agents, width, onStop }: Props) {
  const { colors } = useTheme();
  const { agentId } = usePanel();

  if (agents.length === 0) {
    return (
      <text attributes={TextAttributes.DIM} wrapMode="word">
        No agents yet. Start a message with /team to split a job between agents that work side by side.
      </text>
    );
  }

  const selected = agents.find(({ id }) => id === agentId);
  if (selected) return <AgentDetails agent={selected} width={width} onStop={onStop} />;

  const tokens = agents.reduce((sum, agent) => sum + agent.tokens, 0);
  return (
    <box width="100%" gap={1}>
      <box width="100%">
        <box flexDirection="row" gap={1}>
          <ProgressBar
            value={countEnded(agents)}
            total={agents.length}
            width={Math.max(5, width - 18)}
            color={colors.info}
          />
          <text wrapMode="none">{countEnded(agents)} of {agents.length} finished</text>
        </box>
        <text attributes={TextAttributes.DIM}>
          {plural(agents.length, "agent")} · {formatTokens(tokens)} tokens
        </text>
      </box>
      {agents.map((agent) => <AgentRow key={agent.id} agent={agent} />)}
    </box>
  );
};
