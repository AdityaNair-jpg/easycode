import { useTheme } from "../../providers/theme";
import type { ClientMessagePart } from "../../hooks/use-chat";
import type { Mode } from "@easycode/database/enums";
import { getModeColor, getModeLabel } from "../../lib/mode";
import { getAgents, getTasks } from "../../lib/parts";
import { TaskLine } from "./task-line";
import { TeamCard } from "./team-card";
import { ThinkingBlock } from "./thinking-block";
import { ToolRow } from "./tool-row";
import { TextAttributes } from "@opentui/core";

type Props = {
  parts: ClientMessagePart[];
  model: string;
  mode: Mode;
  duration?: string;
  streaming?: boolean;
  interrupted?: boolean;
};

type PartGroup = {
  type: ClientMessagePart["type"];
  parts: ClientMessagePart[];
  key: string;
};

function groupConsecutiveParts(parts: ClientMessagePart[]): PartGroup[] {
  const groups: PartGroup[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const lastGroup = groups[groups.length - 1];

     if (lastGroup && lastGroup.type === part.type) {
      lastGroup.parts.push(part);
     } else {
      const key = 
        part.type === "tool-call" ? `group-tc-${part.id}` : `group-${part.type}-${i}`;
      groups.push({ type: part.type, parts: [part], key });
     }
  }

  return groups;
};

export function BotMessage({ 
  parts,
  model,
  mode,
  duration,
  streaming = false,
  interrupted = false,
}: Props) {
  const { colors, syntaxStyle } = useTheme();
  // Only the part still being written is incomplete markdown
  const lastPart = parts[parts.length - 1];
  const lastTaskList = parts.findLast((part) => part.type === "tool-call" && part.name === "updateTasks");

  return (
    <box width="100%" alignItems="center">
      {groupConsecutiveParts(parts).map((group) => (
        <box key={group.key} paddingY={1} width="100%">
          {group.parts.map((part, j) => {
            if (part.type === "reasoning") {
              return (
                <ThinkingBlock
                  key={`reasoning-${j}`}
                  text={part.text}
                  live={streaming && part === lastPart}
                />
              );
            }

            if (part.type === "tool-call") {
              const agents = getAgents(part);
              if (agents.length > 0) return <TeamCard key={part.id} agents={agents} />;
              if (part.name === "updateTasks") {
                // Only the latest list counts
                return part === lastTaskList
                  ? <TaskLine key={part.id} tasks={getTasks([part])} color={getModeColor(mode, colors)} />
                  : null;
              }
              return <ToolRow key={part.id} part={part} live={streaming} />;
            }

            if (part.type === "text") {
              return (
                <box key={`text-${j}`} paddingX={3} width="100%">
                  <markdown
                    content={part.text}
                    syntaxStyle={syntaxStyle}
                    streaming={streaming && part === lastPart}
                  />
                </box>
              );
            }
            
            return null;
          })}
        </box>
      ))}

      <box paddingX={3} paddingBottom={1} gap={1} width="100%">
        <box flexDirection="row" gap={2}>
          
          <text
            attributes={interrupted ? TextAttributes.DIM : 0}
            fg={interrupted ? undefined : getModeColor(mode, colors)}
          >
            ◉
          </text>
          
          <box flexDirection="row" gap={1}>
            
            <text attributes={interrupted ? TextAttributes.DIM : 0}>
              {getModeLabel(mode)}
            </text>

            <text attributes={TextAttributes.DIM} fg={colors.dimSeparator}>
              ›
            </text>
            <text attributes={TextAttributes.DIM}>{model}</text>
            {(duration || interrupted) && (
              <>
                <text attributes={TextAttributes.DIM} fg={colors.dimSeparator}>
                  ›
                </text>
                <text attributes={TextAttributes.DIM}>
                  {interrupted ? "interrupted" : duration}
                </text>
              </>
            )}
          </box>
        </box>
      </box>
    </box>
  );
};