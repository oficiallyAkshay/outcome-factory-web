// The Chat tab: a React island inside the plain-module page. Messages, streaming and tool-call states come from the AI SDK
// (useChat over the engine's UI message stream); every part on screen is an AI Elements component, except the error row
// (AI Elements has no error part; its button is the shadcn Button the parts use). scripts/vendor-chat.mjs bundles this file into web/vendor/chat/chat.js.
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart } from "ai";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { PromptInput, PromptInputBody, PromptInputFooter, PromptInputSubmit, PromptInputTextarea, PromptInputTools } from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";

// What a tool call says on its header. A name not listed shows as the engine sent it.
const TOOL_TITLES: Record<string, string> = {
  file_ticket: "File a ticket",
  file_outcome: "File an outcome",
  read_outcome: "Read the outcome",
  read_ticket: "Read a ticket",
  read_runs: "Read the runs",
  read_pull_requests: "Read the pull requests",
};

// The engine's refusal comes as its JSON body ({ error }); show its words, else the message as it came.
const reason = (e: Error) => { try { return JSON.parse(e.message).error ?? e.message; } catch { return e.message || "no reply"; } };

// A chat about a question (views/question.js) passes the words that frame it: messages (its history, from the engine), readOnly (a closed
// question keeps its chat but takes no new message), and the empty state, the placeholder and the reading line it shows.
type Props = { outcome: { id: string; title: string }; api: string; headers?: Record<string, string>; fetch?: typeof fetch;
  messages?: any[]; readOnly?: boolean; placeholder?: string; emptyTitle?: string; emptyText?: string; reading?: string;
  say?: (text: string) => string }; // say: the page's last word on a message's text (its times in the reader's own zone)

function ChatPane({ outcome, api, headers, fetch, messages: past, readOnly, placeholder, emptyTitle, emptyText, reading, say = (t) => t }: Props) {
  const [transport] = useState(() => new DefaultChatTransport({ api, headers, fetch }));
  const { messages, sendMessage, status, error, stop, regenerate } = useChat({ transport, messages: past });
  const busy = status === "submitted" || status === "streaming";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {messages.length === 0 ? (
            <ConversationEmptyState
              title={emptyTitle ?? `Ask about ${outcome.title}`}
              description={emptyText ?? "It reads the report, the lines, the tickets, the merged pull requests and the runs. It can file a ticket or an outcome when you ask. It changes nothing else."}
            />
          ) : (
            messages.map((m) => (
              <Message from={m.role} key={m.id}>
                <MessageContent>
                  {m.parts.map((p, i) => {
                    if (p.type === "text") return <MessageResponse key={i} isAnimating={busy && m === messages.at(-1)}>{say(p.text)}</MessageResponse>;
                    if (isToolUIPart(p)) {
                      const name = getToolName(p);
                      return (
                        <Tool key={i}>
                          <ToolHeader type={p.type as any} state={p.state} title={TOOL_TITLES[name] ?? name} />
                          <ToolContent>
                            <ToolInput input={p.input} />
                            <ToolOutput output={p.output} errorText={p.errorText} />
                          </ToolContent>
                        </Tool>
                      );
                    }
                    return null;
                  })}
                </MessageContent>
              </Message>
            ))
          )}
          {status === "submitted" && <Shimmer className="text-sm">{reading ?? "Reading the outcome"}</Shimmer>}
          {error && (
            <div role="alert" className="flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <span className="flex-1">The chat could not answer: {reason(error)}</span>
              <Button size="sm" variant="outline" onClick={() => regenerate()}>Try again</Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      {readOnly ? <p className="mt-3 text-sm text-muted-foreground" role="status">This question is closed. Its chat stays here to read.</p> : (
      <PromptInput className="mt-3" onSubmit={({ text }) => { if (text?.trim()) sendMessage({ text }); }}>
        <PromptInputBody>
          <PromptInputTextarea placeholder={placeholder ?? "Ask about this outcome, or ask it to file a ticket"} />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools />
          <PromptInputSubmit status={status} onStop={stop} />
        </PromptInputFooter>
      </PromptInput>)}
    </div>
  );
}

// Mount a fresh chat into el. Returns the unmount: the page calls it when the tab closes, so the next open is a new session.
export function mountChat(el: HTMLElement, props: Props) {
  const root = createRoot(el);
  root.render(<ChatPane {...props} />);
  return () => root.unmount();
}

export { PanelView, panelMarkup, mountPanelView, replyParts } from "./panel";
