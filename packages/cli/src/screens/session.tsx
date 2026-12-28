import { memo, useState, useEffect, useMemo } from "react";
import { useParams, useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { useKeyboard, useTerminalDimensions } from "@opentui/react";
import { messagePartsSchema, type SupportedChatModelId } from "@easycode/shared";
import type { InferResponseType } from "hono/client";
import { ActivityStrip } from "../components/activity-strip";
import { SessionBar } from "../components/session-bar";
import { SessionShell } from "../components/session-shell";
import { MIN_TERMINAL_WIDTH, SidePanel } from "../components/side-panel";
import { ApprovalPrompt } from "../components/approval-prompt";
import { 
  UserMessage, 
  BotMessage, 
  ErrorMessage
} from "../components/messages";
import { useToast } from "../providers/toast";
import { useChat } from "../hooks/use-chat";
import { usePromptConfig } from "../providers/prompt-config";
import type { Message, ClientMessagePart } from "../hooks/use-chat";
import { apiClient } from "../lib/api-client";
import { formatDuration } from "../lib/format";
import { getErrorMessage } from "../lib/http-errors";
import { MessageStatus } from "@easycode/database/enums";
import { useKeyboardLayer } from "../providers/keyboard-layer";
import { ExpandedProvider } from "../providers/expanded";
import { usePanel } from "../providers/panel";
import { useTheme } from "../providers/theme";
import { useSessionWork } from "../hooks/use-session-work";
import { getModeColor } from "../lib/mode";

type SessionData = InferResponseType<(typeof apiClient.sessions)[":id"]["$get"], 200>;

const sessionLocationSchema = z.object({
  session: z.custom<SessionData>((val) => val != null && typeof val === "object" && "id" in val),
});

function mapDbMessages(dbMessages: SessionData["messages"]): Message[] {
  return dbMessages.map((m): Message => {
    if (m.role === "ERROR") {
      return { id: m.id, role: "error", content: m.content };
    }

    if (m.role === "USER") {
      return {
        id: m.id,
        role: "user",
        content: m.content,
        mode: m.mode,
        model: m.model as SupportedChatModelId,
      };
    }

    const parsedParts = m.parts == null ? null : messagePartsSchema.safeParse(m.parts);
    const parts: ClientMessagePart[] = parsedParts?.success
      ? parsedParts.data.map((p) =>
          p.type === "tool-call" ? { ...p, status: "done" as const } : p,
        )
      : [];

    return {
      id: m.id,
      role: "assistant",
      content: m.content,
      model: m.model as SupportedChatModelId,
      mode: m.mode,
      parts,
      ...(m.duration != null ? { duration: formatDuration(m.duration * 1000) } : {}),
      interrupted: m.status === MessageStatus.INTERRUPTED,
    };
  });
};

// Finished messages never change, and every word of a new reply redraws the
// conversation
const ChatMessage = memo(function ChatMessage(
  { msg }: {
    msg: Message
  }
) {
  if (msg.role === "user") {
    return <UserMessage message={msg.content} mode={msg.mode} />;
  }

  if (msg.role === "error") {
    return <ErrorMessage message={msg.content} />;
  }

  return (
    <BotMessage
      parts={msg.parts}
      model={msg.model}
      mode={msg.mode}
      duration={msg.duration}
      streaming={false}
      interrupted={msg.interrupted}
    />
  );
});

// Deploy commands outlive an interrupted reply (see the server's commands.ts)
function hasRunningCommand(parts: ClientMessagePart[]): boolean {
  return parts.some(
    (part) =>
      part.type === "tool-call" &&
      part.status === "calling" &&
      ["runCommand", "checkCommand"].includes(part.name),
  );
};

const NO_PARTS: ClientMessagePart[] = [];

function SessionChat({ session }: { session: SessionData }) {
  const [initialMessages] = useState(() => mapDbMessages(session.messages));
  const { mode, model } = usePromptConfig();
  const { isTopLayer } = useKeyboardLayer();
  const toast = useToast();
  const panel = usePanel();
  const { colors } = useTheme();
  const {
    messages,
    streaming,
    contextTokens,
    submit,
    abort,
    interrupt,
    answerApproval,
    stopAgent,
  } = useChat(session.id, initialMessages);

  // Stop the pending reply when the user leaves this session.
  useEffect(() => {
    return () => abort();
  }, [abort]);

  const isStreaming = streaming.status === "streaming";
  const handleInterrupt = () => {
    if (!isStreaming) return;
    if (hasRunningCommand(streaming.parts)) {
      toast.show({
        message: "The command keeps running, because stopping a deployment halfway can break it. Ask easyCode to check on it or stop it.",
        duration: 8000,
      });
    }
    interrupt();
  };

  useKeyboard((key) => {
    if (!isTopLayer("base")) return;

    if (key.name === "escape" && isStreaming) {
      // Works even before the first streamed chunk arrives
      key.preventDefault();
      handleInterrupt();
    } else if (key.name === "p" && key.ctrl) {
      key.preventDefault();
      panel.toggle();
    }
  });

  const { width: terminalWidth } = useTerminalDimensions();
  const liveParts = isStreaming ? streaming.parts : NO_PARTS;
  const { work, liveWork } = useSessionWork(messages, liveParts, panel.agentId);

  // On a wide terminal there is room to show tasks and agents as they start
  const hasLiveTasks = liveWork.tasks.length > 0;
  const hasLiveAgents = liveWork.agents.length > 0;
  const hasRoom = terminalWidth >= MIN_TERMINAL_WIDTH;
  const { suggest } = panel;
  useEffect(() => {
    if (hasRoom && hasLiveTasks) suggest("tasks");
  }, [hasRoom, hasLiveTasks, suggest]);
  useEffect(() => {
    if (hasRoom && hasLiveAgents) suggest("team");
  }, [hasRoom, hasLiveAgents, suggest]);

  const approvals = isStreaming ? streaming.approvals : [];
  const approval = approvals[0];

  const handleAnswer = async (approvalId: string, approved: boolean) => {
    try {
      await answerApproval(approvalId, approved);
      return true;
    } catch (error) {
      toast.show({
        variant: "error",
        message: error instanceof Error ? error.message : "Failed to send your answer",
      });
      // The server takes the end of the reply as a "no", so refusing always
      // works, even when answers don't get through
      if (!approved) interrupt();
      return false;
    }
  };

  const handleStopAgent = async (agentId: string) => {
    try {
      await stopAgent(agentId);
    } catch (error) {
      toast.show({
        variant: "error",
        message: error instanceof Error ? error.message : "Failed to stop the agent",
      });
    }
  };

  return (
    <SessionShell
      bar={<SessionBar title={session.title} changes={work.changes} contextTokens={contextTokens} />}
      panel={panel.isOpen && (
        <SidePanel
          tasks={work.tasks}
          changes={work.changes}
          agents={work.agents}
          live={isStreaming && liveWork.tasks.length > 0}
          color={getModeColor(isStreaming ? streaming.mode : mode, colors)}
          onStopAgent={(agentId) => void handleStopAgent(agentId)}
          terminalWidth={terminalWidth}
        />
      )}
      strip={!panel.isOpen && !approval && (hasLiveTasks || hasLiveAgents) && (
        <ActivityStrip
          tasks={liveWork.tasks}
          agents={liveWork.agents}
          color={getModeColor(isStreaming ? streaming.mode : mode, colors)}
        />
      )}
      onSubmit={(text, submitMode = mode) => submit({ userText: text, mode: submitMode, model })}
      prompt={approval && (
        <ApprovalPrompt
          key={approval.approvalId}
          request={approval}
          waiting={approvals.length - 1}
          onAnswer={(approved) => handleAnswer(approval.approvalId, approved)}
          onCancel={interrupt}
        />
      )}
      reply={isStreaming ? {
        mode: streaming.mode,
        startedAt: streaming.startedAt,
        pausedUntil: streaming.pausedUntil,
        onStop: handleInterrupt,
      } : undefined}
    >
      {messages.map((msg) => (
        <ChatMessage key={msg.id} msg={msg} />
      ))}
      {streaming.status === "streaming" && streaming.parts.length > 0 && (
        <BotMessage
          parts={streaming.parts}
          model={streaming.model}
          mode={streaming.mode}
          streaming
        />
      )}
    </SessionShell>
  );
}

export function Session() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();

  const prefetched = useMemo(() => {
    const parsed = sessionLocationSchema.safeParse(location.state);
    return parsed.success ? parsed.data.session : null;
  }, [location.state]);

  const [session, setSession] = useState<SessionData | null>(prefetched);

  useEffect(() => {
    // Skip fetch if session was passed via location state
    if (prefetched) return;

    setSession(null);

    if (!id) return;

    let ignore = false;
    const fetchSession = async () => {
      try {
        const res = await apiClient.sessions[":id"].$get({ 
          param: { id },
        });
        if (ignore) return;
        if (!res.ok) throw new Error(await getErrorMessage(res));
        const resolved = await res.json();
        setSession(resolved);
      } catch (err) {
        if (ignore) return;
        toast.show({
          variant: "error",
          message: err instanceof Error ? err.message : "Failed to load session",
        });
        navigate("/", { replace: true });
      }
    };

    fetchSession();
    return () => {
      ignore = true;
    };
  }, [id, prefetched, toast, navigate]);

  if (!session) {
    return <SessionShell onSubmit={() => {}} inputDisabled loading />;
  }

  return (
    <ExpandedProvider key={session.id}>
      <SessionChat session={session} />
    </ExpandedProvider>
  );
};