import { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Wrench,
  AlertTriangle,
  Brain,
} from "lucide-react";
import type { FilePart, Message, Part, ReasoningPart, TextPart, ToolPart } from "../types";

interface Props {
  messages: Message[];
  loading: boolean;
  onNotice: (text: string) => void;
}

export function MessageView({ messages, loading, onNotice }: Props) {
  if (loading && messages.length === 0) {
    return (
      <div className="empty-state">
        <Loader2 size={22} className="spin" />
        <span>加载会话消息…</span>
      </div>
    );
  }
  if (messages.length === 0) {
    return (
      <div className="empty-state welcome">
        <div className="welcome-mark">&gt;_</div>
        <h2>OpenCode Desktop</h2>
        <p>在下方输入需求即可开始。复制、粘贴、选中文本都和普通桌面应用一样。</p>
        <div className="welcome-tips">
          <span><kbd>Ctrl</kbd>+<kbd>V</kbd> 粘贴文本 / 图片</span>
          <span><kbd>Ctrl</kbd>+<kbd>C</kbd> 复制选中内容</span>
          <span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 发送</span>
        </div>
      </div>
    );
  }

  return (
    <div className="message-list">
      {messages.map((m) => (
        <MessageItem key={m.info.id} message={m} onNotice={onNotice} />
      ))}
    </div>
  );
}

function MessageItem({ message, onNotice }: { message: Message; onNotice: (t: string) => void }) {
  const isUser = message.info.role === "user";
  const err = message.info.error;

  return (
    <div className={`msg-row ${isUser ? "user" : "assistant"}`}>
      <div className="msg-avatar">{isUser ? "U" : "OC"}</div>
      <div className="msg-body">
        <div className="msg-meta">
          <span className="msg-role">{isUser ? "你" : "OpenCode"}</span>
          {!isUser && (message.info.modelID || (message.info.model?.modelID)) && (
            <span className="msg-model">{message.info.modelID || message.info.model?.modelID}</span>
          )}
          <span className="msg-time">
            {new Date(message.info.time.created).toLocaleTimeString("zh-CN", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>

        <div className="msg-content">
          {message.parts.map((part) => (
            <PartView key={part.id} part={part} onNotice={onNotice} />
          ))}
          {message.parts.length === 0 && !isUser && <LoadingDots />}
        </div>

        {err && (
          <div className="msg-error">
            <AlertTriangle size={14} />
            <span>{err.data?.message || err.message || err.name || "发生错误"}</span>
          </div>
        )}

        {!isUser && message.info.tokens && (
          <div className="msg-stats">
            <span>↑ {message.info.tokens.input ?? 0}</span>
            <span>↓ {message.info.tokens.output ?? 0}</span>
            {typeof message.info.cost === "number" && message.info.cost > 0 && (
              <span>${message.info.cost.toFixed(4)}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function PartView({ part, onNotice }: { part: Part; onNotice: (t: string) => void }) {
  switch (part.type) {
    case "text":
      return <MarkdownText text={(part as TextPart).text} onNotice={onNotice} />;
    case "reasoning":
      return <ReasoningBlock part={part as ReasoningPart} />;
    case "tool":
      return <ToolBlock part={part as ToolPart} />;
    case "file":
      return <FileBlock part={part as FilePart} />;
    default:
      return null;
  }
}

function MarkdownText({ text, onNotice }: { text: string; onNotice: (t: string) => void }) {
  if (!text) return null;
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">{children}</a>
          ),
          pre: ({ children }) => <CodeBlock onNotice={onNotice}>{children}</CodeBlock>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function CodeBlock({
  children,
  onNotice,
}: {
  children?: React.ReactNode;
  onNotice: (t: string) => void;
}) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = () => {
    const code = ref.current?.innerText ?? "";
    navigator.clipboard.writeText(code).then(
      () => {
        setCopied(true);
        onNotice("已复制代码");
        window.setTimeout(() => setCopied(false), 1500);
      },
      () => onNotice("复制失败"),
    );
  };

  return (
    <div className="code-block">
      <button className="code-copy" onClick={copy} title="复制代码">
        {copied ? <Check size={13} /> : <Copy size={13} />}
        <span>{copied ? "已复制" : "复制"}</span>
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

function ReasoningBlock({ part }: { part: ReasoningPart }) {
  const [open, setOpen] = useState(false);
  if (!part.text?.trim()) return null;
  return (
    <div className="fold-block reasoning">
      <button className="fold-header" onClick={() => setOpen((v) => !v)}>
        <Brain size={14} />
        <span>思考过程</span>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {open && <div className="fold-body">{part.text}</div>}
    </div>
  );
}

function ToolBlock({ part }: { part: ToolPart }) {
  const [open, setOpen] = useState(false);
  const state = part.state ?? { status: "pending" };
  const statusIcon =
    state.status === "running" || state.status === "pending" ? (
      <Loader2 size={14} className="spin" />
    ) : state.status === "error" ? (
      <AlertTriangle size={14} className="err" />
    ) : (
      <Check size={14} className="ok" />
    );
  const title = state.title || part.tool;
  const inputText = safeStringify(state.input);
  const outputText = state.output || state.error || "";

  return (
    <div className="fold-block tool">
      <button className="fold-header" onClick={() => setOpen((v) => !v)}>
        <Wrench size={14} />
        <span className="tool-title">{title}</span>
        {statusIcon}
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {open && (
        <div className="fold-body tool-body">
          {inputText && (
            <div className="tool-section">
              <div className="tool-label">输入</div>
              <pre>{inputText}</pre>
            </div>
          )}
          {outputText && (
            <div className="tool-section">
              <div className="tool-label">输出</div>
              <pre>{outputText.slice(0, 8000)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FileBlock({ part }: { part: FilePart }) {
  if (part.mime?.startsWith("image/")) {
    return <img className="msg-image" src={part.url} alt={part.filename || "attachment"} />;
  }
  return (
    <div className="file-chip">
      <span>📎 {part.filename || part.mime}</span>
    </div>
  );
}

function LoadingDots() {
  return (
    <span className="thinking-dots">
      <i /><i /><i />
    </span>
  );
}

function safeStringify(value: unknown): string {
  if (!value) return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
