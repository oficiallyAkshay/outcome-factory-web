// The one chat panel's view (web/chatpanel.js), drawn with the AI SDK message parts and the AI Elements components: the message list
// (Conversation, Message, MessageResponse), a reply's tool or action parts (Tool), the waiting line (Shimmer) and the message box
// (PromptInput with its Stop). The page keeps only what these parts lack: the contract lookup, the press records, the closed note and
// the app's own file, screen grab, dictation and voice parts, which arrive here as ready HTML in `slots`.
import { getToolName, isToolUIPart, parseJsonEventStream, readUIMessageStream, uiMessageChunkSchema } from "ai";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server.edge"; // the browser build opens a message port when it loads, which keeps a test process alive
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { PromptInput, PromptInputBody, PromptInputFooter, PromptInputProvider, PromptInputSubmit, PromptInputTextarea, PromptInputTools } from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";
import { Button } from "@/components/ui/button";

type Part = { type: string; [k: string]: any };
export type PanelMessage = { id: string; from: "owner" | "agent"; text: string; parts?: Part[]; action?: { id: string; label: string; doneLabel?: string; done?: boolean } };
export type PanelProps = {
  state: string; // never, before, reading, replying, failed, action-wait, action-done, closed
  messages: PanelMessage[]; error?: string; draft?: string; draftKey?: number;
  words: Record<string, string>;
  slots?: { above?: string; head?: string; tools?: string; note?: string; drop?: string };
  onSend?: (text: string) => void; onStop?: () => void; onRetry?: () => void; onAct?: (id: string) => void; onInput?: (text: string) => void;
};

const Html = ({ html, className }: { html?: string; className?: string }) =>
  html ? <div className={className ?? "contents"} dangerouslySetInnerHTML={{ __html: html }} /> : null;

const partsOf = (m: PanelMessage): Part[] => (m.parts?.length ? m.parts : m.text ? [{ type: "text", text: m.text }] : []);

function Parts({ m, live, words }: { m: PanelMessage; live: boolean; words: Record<string, string> }) {
  return (
    <>
      {partsOf(m).map((p, i) => {
        if (p.type === "text") return <MessageResponse key={i} isAnimating={live}>{p.text}</MessageResponse>;
        if (isToolUIPart(p as any)) {
          return (
            <Tool key={i}>
              <ToolHeader type={p.type as any} state={p.state} title={p.title ?? getToolName(p as any)} />
              <ToolContent><ToolInput input={p.input} /><ToolOutput output={p.output} errorText={p.errorText} /></ToolContent>
            </Tool>
          );
        }
        return null;
      })}
      {m.action && (
        // An action a reply carries is a tool part: it waits for the press (input-available), then reads done (output-available).
        <div className="cp-act" data-cp-action>
          <Tool defaultOpen>
            <ToolHeader type="tool-action" state={m.action.done ? "output-available" : "input-available"} title={m.action.label} />
            <ToolContent>
              {m.action.done ? <p className="cp-done p-3 text-sm" role="status">{m.action.doneLabel ?? words.done}</p>
                : <div className="p-3"><Button size="sm" data-cp-act={m.action.id} onClick={() => actOf(m.action!.id)}>{m.action.label}</Button></div>}
            </ToolContent>
          </Tool>
        </div>
      )}
    </>
  );
}
// The press of an action reaches the panel through the handler of the view that drew it.
let actOf: (id: string) => void = () => {};

export function PanelView(p: PanelProps) {
  const { words: w, state } = p;
  actOf = id => p.onAct?.(id);
  const busy = state === "reading" || state === "replying";
  const status = state === "reading" ? "submitted" : state === "replying" ? "streaming" : state === "failed" ? "error" : "ready";
  const [version] = useState(0);
  return (
    <section className="cp flex h-full min-h-0 flex-col" data-state={state}>
      <Conversation className="cp-list min-h-0 flex-1">
        <ConversationContent>
          {p.messages.length === 0 ? <ConversationEmptyState title={w.never} description={w.neverText} />
            : p.messages.map((m, i) => (
              <Message from={m.from === "owner" ? "user" : "assistant"} key={m.id} data-msg={m.id}>
                <MessageContent><Parts m={m} live={state === "replying" && i === p.messages.length - 1} words={w} /></MessageContent>
              </Message>
            ))}
          {state === "reading" && <Shimmer className="cp-status text-sm">{w.reading}</Shimmer>}
          {state === "failed" && (
            <div role="alert" className="cp-fail flex items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <span className="flex-1">{p.error || w.failed}</span>
              <Button size="sm" variant="outline" data-cp-retry onClick={() => p.onRetry?.()}>{w.retry}</Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      {state === "closed" ? <p className="cp-closed mt-3 text-sm text-muted-foreground" role="status">{w.closed}</p> : (
        <>
          <Html html={p.slots?.above} />
          <PromptInputProvider key={`${p.draftKey ?? version}`} initialInput={p.draft ?? ""}>
            <PromptInput className="cp-box mt-3" onSubmit={({ text }) => { if (text?.trim() && !busy) p.onSend?.(text.trim()); }}>
              <Html html={p.slots?.head} />
              <PromptInputBody>
                <PromptInputTextarea data-cp-text rows={2} placeholder={w.field} aria-label={w.field} onChange={e => p.onInput?.(e.currentTarget.value)} />
              </PromptInputBody>
              <PromptInputFooter>
                <PromptInputTools><Html html={p.slots?.tools} /></PromptInputTools>
                <PromptInputSubmit status={status as any} onStop={() => p.onStop?.()} data-cp-stop={state === "replying" ? "" : undefined} />
              </PromptInputFooter>
              <Html html={p.slots?.note} />
              <Html html={p.slots?.drop} />
            </PromptInput>
          </PromptInputProvider>
        </>
      )}
    </section>
  );
}

// The panel's markup as a string (the tests read every state through the real parts), and the live mount: update(props) draws again.
export const panelMarkup = (props: PanelProps) => renderToStaticMarkup(<PanelView {...props} />);
export function mountPanelView(el: HTMLElement, props: PanelProps) {
  const root = createRoot(el);
  root.render(<PanelView {...props} />);
  return { update: (next: PanelProps) => root.render(<PanelView {...next} />), unmount: () => root.unmount() };
}

// The engine's AI SDK UI message stream (the Chat tab's route) read part by part: each step yields the reply's parts so far.
export async function* replyParts(response: Response) {
  const chunks = parseJsonEventStream({ stream: response.body!, schema: uiMessageChunkSchema as any }).pipeThrough(
    new TransformStream<any, any>({ transform(r, ctl) { if (r.success) ctl.enqueue(r.value); } }));
  for await (const message of readUIMessageStream({ stream: chunks })) yield (message.parts ?? []) as Part[];
}
