import { useTheme } from "../../providers/theme";
import type { ClientMessagePart } from "../../hooks/use-chat";
import type { Mode } from "@easycode/database/enums";
import { getModeColor, getModeLabel } from "../../lib/mode";
import { getAgents, getTasks } from "../../lib/parts";
import { getReplySections } from "../../lib/reply-sections";
import { StepList } from "./step-list";
import { TaskLine } from "./task-line";
import { TeamCard } from "./team-card";
import { Text } from "../text";

type Props = {
  parts: ClientMessagePart[];
  model: string;
  mode: Mode;
  duration?: string;
  streaming?: boolean;
  interrupted?: boolean;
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
  const sections = getReplySections(parts);

  return (
    <box width="100%" alignItems="center" gap={1} paddingTop={1}>
      {sections.map((section, index) => {
        const isCurrent = streaming && index === sections.length - 1;

        if (section.type === "team") {
          return <TeamCard key={section.key} agents={getAgents(section.part)} />;
        }
        if (section.type === "text") {
          return (
            <box key={section.key} paddingX={3} width="100%">
              <markdown
                content={section.part.text}
                fg={colors.text}
                syntaxStyle={syntaxStyle}
                // Only the text still being written is incomplete markdown
                streaming={isCurrent}
              />
            </box>
          );
        }
        return (
          <box key={section.key} width="100%">
            <StepList steps={section.steps} streaming={streaming} isCurrent={isCurrent} />
            {section.taskList ? (
              <TaskLine tasks={getTasks([section.taskList])} color={getModeColor(mode, colors)} />
            ) : null}
          </box>
        );
      })}

      <box paddingX={3} paddingBottom={1} gap={1} width="100%">
        <box flexDirection="row" gap={2}>
          
          <Text
            quiet={interrupted}
            fg={interrupted ? undefined : getModeColor(mode, colors)}
          >
            ◉
          </Text>
          
          <box flexDirection="row" gap={1}>
            
            <Text quiet={interrupted}>
              {getModeLabel(mode)}
            </Text>

            <Text fg={colors.dimSeparator}>
              ›
            </Text>
            <Text quiet>{model}</Text>
            {(duration || interrupted) && (
              <>
                <Text fg={colors.dimSeparator}>
                  ›
                </Text>
                <Text quiet>
                  {interrupted ? "interrupted" : duration}
                </Text>
              </>
            )}
          </box>
        </box>
      </box>
    </box>
  );
};