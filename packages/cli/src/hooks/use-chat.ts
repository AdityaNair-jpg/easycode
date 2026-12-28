import { useState, useRef, useCallback, useEffect } from "react";
import { EventSourceParserStream } from "eventsource-parser/stream";
import type { ClientResponse } from "hono/client";
import { apiClient } from "../lib/api-client";
import { formatDuration } from "../lib/format";
import { getErrorMessage } from "../lib/http-errors";
import type { Mode } from "@easycode/database/enums";
import { 
  chatStreamEventSchema, 
  type AgentRun,
  type ApprovalRequest,
  type SupportedChatModelId
} from "@easycode/shared";

export type ClientToolCallPart = {
  type: "tool-call";
  id: string;
  name: string;
  args: Record<string, unknown>;
  result?: string;
  status: "calling" | "done";
  // Live state of the agents a runAgents call started, until it has a result
  agents?: AgentRun[];
};

export type ClientMessagePart =
  | { type: "reasoning"; text: string }
  | ClientToolCallPart
  | { type: "text"; text: string };

export type Message =
  | { 
      id: string;
      role: "user";
      content: string;
      mode: Mode;
      model: SupportedChatModelId
    }
  | {
      id: string;
      role: "assistant";
      content: string;
      mode: Mode;
      model: SupportedChatModelId;
      parts: ClientMessagePart[];
      duration?: string;
      interrupted?: boolean;
    }
  | { id: string; role: "error"; content: string };

type StreamingState =
  | { status: "idle" }
  | { 
      status: "streaming";
      parts: ClientMessagePart[];
      // Commands waiting for the user's yes or no, oldest first
      approvals: ApprovalRequest[];
      mode: Mode;
      model: SupportedChatModelId;
      startedAt: number;
      // Set while the provider's rate limit holds the reply up
      pausedUntil: number | null;
    };

type ActiveStream = {
  requestId: string;
  controller: AbortController;
  mode: Mode;
  model: SupportedChatModelId;
  parts: ClientMessagePart[];
  approvals: ApprovalRequest[];
  startedAt: number;
  pausedUntil: number | null;
  interruptedCaptured: boolean;
};

type SubmitParams = {
  userText: string;
  mode: Mode;
  model: SupportedChatModelId;
};

type RunStreamParams = {
  mode: Mode;
  model: SupportedChatModelId;
  request: (controller: AbortController) => Promise<ClientResponse<unknown>>;
};

export function useChat(
  sessionId: string,
  initialMessages: Message[],
) {
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [streaming, setStreaming] = useState<StreamingState>({
    status: "idle"
  });
  // Unknown until the first reply, because it isn't stored
  const [contextTokens, setContextTokens] = useState<number | null>(null);
  const activeStreamRef = useRef<ActiveStream | null>(null);

  const updateMessages = useCallback((updater: (prev: Message[]) => Message[]) => {
    setMessages((prev) => updater(prev));
  }, []);

  const isActiveRequest = useCallback((requestId: string) => {
    return activeStreamRef.current?.requestId === requestId;
  }, []);

  const emitUpdate = useCallback((
    requestId: string,
    update: Partial<Pick<ActiveStream, "parts" | "approvals" | "pausedUntil">>,
  ) => {
    if (!isActiveRequest(requestId)) return;

    const activeStream = activeStreamRef.current;
    if (!activeStream) return;

    Object.assign(activeStream, update);
    setStreaming({
      status: "streaming",
      parts: activeStream.parts,
      approvals: activeStream.approvals,
      mode: activeStream.mode,
      model: activeStream.model,
      startedAt: activeStream.startedAt,
      pausedUntil: activeStream.pausedUntil,
    });
  }, [isActiveRequest]);

  const emitParts = useCallback((
    requestId: string,
    parts: ClientMessagePart[],
  ) => {
    emitUpdate(requestId, { parts: [...parts] });
  }, [emitUpdate]);

  const captureInterruptedMessage = useCallback((
    activeStream: ActiveStream
  ) => {
    if (
      activeStream.interruptedCaptured ||
      activeStream.parts.length === 0
    ) {
      return;
    }

    activeStream.interruptedCaptured = true;
    // Nothing goes on after the reply has ended, apart from deploy commands
    const parts = activeStream.parts.map((part): ClientMessagePart =>
      part.type === "tool-call" && part.agents
        ? {
            ...part,
            agents: part.agents.map((agent) =>
              agent.status === "waiting" || agent.status === "running"
                ? { ...agent, status: "stopped", pausedUntil: undefined }
                : agent,
            ),
          }
        : part,
    );
    const fullText = parts
      .filter((p) => p.type === "text")
      .map((p) => p.text)
      .join("");

    updateMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: fullText,
        mode: activeStream.mode,
        model: activeStream.model,
        parts,
        interrupted: true,
      },
    ]);
  }, [updateMessages]);

  const clearStream = useCallback(
    (requestId: string) => {
      if (!isActiveRequest(requestId)) return;

      activeStreamRef.current = null;
      setStreaming({ status: "idle" });
    },
    [isActiveRequest],
  );

  const handleStream = useCallback(async (
    response: ClientResponse<unknown>,
    activeStream: ActiveStream
  ) => {
    if (!isActiveRequest(activeStream.requestId)) return;

    if (!response.ok) {
      const message = await getErrorMessage(response);
      updateMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "error",
          content: message,
        },
      ]);
      return;
    };

    const parts: ClientMessagePart[] = [];

    const stream = response
      .body!.pipeThrough(new TextDecoderStream())
      .pipeThrough(new EventSourceParserStream());

    for await (const { data } of stream) {
      if (!isActiveRequest(activeStream.requestId)) return;

      let event;

      try {
        event = chatStreamEventSchema.parse(JSON.parse(data));
      } catch (err) {
        const message = err instanceof Error ? err.message : "Invalid stream event";
        updateMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "error",
            content: message,
          },
        ]);
        break;
      }

      switch (event.type) {
        case "reasoning-delta": {
          const last = parts[parts.length - 1];
          if (last && last.type === "reasoning") {
            last.text += event.text;
          } else {
            parts.push({ type: "reasoning", text: event.text });
          }
          emitParts(activeStream.requestId, parts);
          break;
        }
        case "tool-call": {
          const early = parts.find(
            (p): p is ClientToolCallPart => p.type === "tool-call" && p.id === event.toolCallId,
          );
          if (early) early.args = event.args;
          else parts.push({
            type: "tool-call",
            id: event.toolCallId,
            name: event.toolName,
            args: event.args,
            status: "calling",
          });
          emitParts(activeStream.requestId, parts);
          break;
        }
        case "tool-result": {
          const tc = parts.find(
            (p): p is ClientToolCallPart => p.type === "tool-call" && p.id === event.toolCallId,
          );
          if (tc) {
            tc.result = event.result;
            tc.status = "done";
          }
          emitParts(activeStream.requestId, parts);
          break;
        }
        case "agent-update": {
          // The first update can overtake the call it belongs to
          let call = parts.find(
            (p): p is ClientToolCallPart => p.type === "tool-call" && p.id === event.toolCallId,
          );
          if (!call) {
            call = { type: "tool-call", id: event.toolCallId, name: "runAgents", args: {}, status: "calling" };
            parts.push(call);
          }

          const agents = call.agents ?? [];
          const known = agents.find(({ id }) => id === event.agent.id);
          const agent: AgentRun = {
            ...event.agent,
            changes: [...(known?.changes ?? []), ...(event.change ? [event.change] : [])],
          };
          call.agents = known
            ? agents.map((other) => (other.id === agent.id ? agent : other))
            : [...agents, agent];
          emitParts(activeStream.requestId, parts);
          break;
        }
        case "usage":
          setContextTokens(event.contextTokens);
          break;
        case "paused":
          emitUpdate(activeStream.requestId, { pausedUntil: event.until });
          break;
        case "approval-request": {
          const { type: _, ...approval } = event;
          emitUpdate(activeStream.requestId, {
            approvals: [...activeStream.approvals, approval],
          });
          break;
        }
        case "text-delta": {
          const last = parts[parts.length - 1];
          if (last && last.type === "text") {
            last.text += event.text;
          } else {
            parts.push({ type: "text", text: event.text });
          }
          emitParts(activeStream.requestId, parts);
          break;
        }
        case "done": {
          if (!isActiveRequest(activeStream.requestId)) return;

          const fullText = parts
            .filter((p) => p.type === "text")
            .map((p) => p.text)
            .join("");

          updateMessages((prev) => [
              ...prev,
              {
                id: event.messageId,
                role: "assistant",
                content: fullText,
                mode: activeStream.mode,
                model: activeStream.model,
                duration: formatDuration(event.durationMs),
                parts: [...parts],
              },
            ]);
          break;
        }
        case "error":
          // What it did before the error stays on screen
          captureInterruptedMessage(activeStream);
          updateMessages((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "error",
              content: event.message,
            },
          ]);
          break;
      }
    }
  }, [updateMessages, emitParts, emitUpdate, isActiveRequest, captureInterruptedMessage]);

  const runStream = useCallback(async (
    { mode, model, request }: RunStreamParams
  ) => {
    const controller = new AbortController();
    const activeStream: ActiveStream = {
      requestId: crypto.randomUUID(),
      controller,
      mode,
      model,
      parts: [],
      approvals: [],
      startedAt: Date.now(),
      pausedUntil: null,
      interruptedCaptured: false,
    };

    activeStreamRef.current = activeStream;
    emitUpdate(activeStream.requestId, {});

    try {
      const response = await request(controller);
      await handleStream(response, activeStream);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }

      if (!isActiveRequest(activeStream.requestId)) return;

      const msg = err instanceof Error ? err.message : String(err);
      updateMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "error",
          content: msg,
        },
      ]);
    } finally {
      clearStream(activeStream.requestId);
    }
  }, [clearStream, emitUpdate, handleStream, isActiveRequest, updateMessages]);

  const stopActiveStream = useCallback((
    capturePartial: boolean
  ) => {
    const activeStream = activeStreamRef.current;
    if (!activeStream) return;

    if (capturePartial) {
      captureInterruptedMessage(activeStream);
    }

    activeStreamRef.current = null;
    setStreaming({ status: "idle" });
    activeStream.controller.abort();
  }, [captureInterruptedMessage]);

  const resume = useCallback(async (
    { mode, model }: Omit<SubmitParams, "userText">
  ) => {
    await runStream({
      mode,
      model,
      request: async (controller) => {
        return apiClient.chat[":sessionId"].resume.$post(
          { param: { sessionId } },
          { init: { signal: controller.signal } },
        );
      },
    });
  }, [runStream, sessionId]);

  // Auto-resume when the conversation ends with a user message that has no reply
  const hasAutoResumedRef = useRef(false);
  useEffect(() => {
    if (hasAutoResumedRef.current) return;
    const last = initialMessages[initialMessages.length - 1];
    if (!last || last.role !== "user") return;

    hasAutoResumedRef.current = true;
    void resume({ mode: last.mode, model: last.model });
  }, [initialMessages, resume]);

  const submit = useCallback(async (
    { userText, mode, model }: SubmitParams
  ) => {
    // Show the partial answer before sending the next message
    stopActiveStream(true);

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: userText,
      mode,
      model,
    };
    updateMessages((prev) => [...prev, userMessage]);

    await runStream({
      mode,
      model,
      request: async (controller) => {
        return apiClient.chat[":sessionId"].$post(
          { 
            param: { sessionId },
            json: { content: userText, mode, model }
          },
          { init: { signal: controller.signal } },
        );
      },
    });
  }, [runStream, sessionId, updateMessages, stopActiveStream]);

  // Answers one waiting command. It stays on screen until the server has the
  // answer, so a failed request can simply be tried again.
  const answerApproval = useCallback(async (approvalId: string, approved: boolean) => {
    const activeStream = activeStreamRef.current;
    if (!activeStream) return;

    const response = await apiClient.chat[":sessionId"].approvals[":approvalId"].$post({
      param: { sessionId, approvalId },
      json: { approved },
    });
    // 404 means the server is no longer waiting, so there is nothing to retry
    if (!response.ok && response.status !== 404) {
      throw new Error(await getErrorMessage(response));
    }

    emitUpdate(activeStream.requestId, {
      approvals: activeStream.approvals.filter((a) => a.approvalId !== approvalId),
    });
  }, [emitUpdate, sessionId]);

  const stopAgent = useCallback(async (agentId: string) => {
    const response = await apiClient.chat[":sessionId"].agents[":agentId"].stop.$post({
      param: { sessionId, agentId },
    });
    // 404 means it has just ended by itself
    if (!response.ok && response.status !== 404) {
      throw new Error(await getErrorMessage(response));
    }
  }, [sessionId]);

  const abort = useCallback(() => {
    stopActiveStream(false);
  }, [stopActiveStream]);

  const interrupt = useCallback(() => {
    stopActiveStream(true);
  }, [stopActiveStream]);

  return { messages, streaming, contextTokens, submit, abort, interrupt, answerApproval, stopAgent };
};