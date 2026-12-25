import { useEffect, useRef, useState } from "react";
import { ArrowUp, ImagePlus, Square, X, Keyboard } from "lucide-react";
import type { ComposerAttachment } from "../types";

interface Props {
  onSend: (text: string, attachments: ComposerAttachment[]) => void;
  onAbort: () => void;
  isRunning: boolean;
  disabled: boolean;
  onNotice: (text: string) => void;
}

export function Composer({ onSend, onAbort, isRunning, disabled, onNotice }: Props) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [enterToSend, setEnterToSend] = useState(false);
  const [showHints, setShowHints] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const submit = () => {
    if (disabled) return;
    if (!text.trim() && attachments.length === 0) return;
    onSend(text, attachments);
    setText("");
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;

    // Ctrl/Cmd + Enter always sends.
    if (mod && e.key === "Enter") {
      e.preventDefault();
      submit();
      return;
    }

    // Plain Enter sends only when the user enabled that mode.
    if (e.key === "Enter" && !e.shiftKey && !mod && enterToSend) {
      e.preventDefault();
      submit();
      return;
    }

    // Ctrl/Cmd + C: never kills the app. With a selection, let the browser copy it.
    // With no selection, abort a running generation or copy the whole draft.
    if (mod && e.key.toLowerCase() === "c") {
      const el = e.currentTarget;
      if (el.selectionStart !== el.selectionEnd) {
        return; // native copy of selected text
      }
      e.preventDefault();
      if (isRunning) {
        onAbort();
        onNotice("已发送中止指令");
      } else if (text) {
        navigator.clipboard.writeText(text).then(
          () => onNotice("已复制输入框内容"),
          () => onNotice("复制失败，请选中文本后按 Ctrl+C"),
        );
      }
      return;
    }

    // Ctrl/Cmd + V is intentionally left untouched so native clipboard paste works.
    if (mod && e.key.toLowerCase() === "v") {
      return;
    }

    if (e.key === "Escape" && isRunning) {
      e.preventDefault();
      onAbort();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const images = items.filter((item) => item.kind === "file" && item.type.startsWith("image/"));
    if (images.length === 0) return;
    e.preventDefault();
    for (const item of images) {
      const file = item.getAsFile();
      if (!file) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const url = typeof reader.result === "string" ? reader.result : "";
        if (!url) return;
        setAttachments((prev) => [
          ...prev,
          {
            type: "file",
            mime: file.type || "image/png",
            filename: `paste-${Date.now()}.png`,
            url,
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
  };

  const pickImage = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = () => {
      for (const file of Array.from(input.files ?? [])) {
        const reader = new FileReader();
        reader.onload = () => {
          const url = typeof reader.result === "string" ? reader.result : "";
          if (!url) return;
          setAttachments((prev) => [
            ...prev,
            { type: "file", mime: file.type, filename: file.name, url },
          ]);
        };
        reader.readAsDataURL(file);
      }
    };
    input.click();
  };

  return (
    <div className="composer-wrap">
      {showHints && (
        <div className="shortcut-popover">
          <div className="shortcut-title">快捷键</div>
          <div className="shortcut-row"><kbd>Ctrl</kbd>+<kbd>V</kbd><span>原生粘贴文本 / 图片</span></div>
          <div className="shortcut-row"><kbd>Ctrl</kbd>+<kbd>C</kbd><span>选中复制；未选中时中止生成</span></div>
          <div className="shortcut-row"><kbd>Ctrl</kbd>+<kbd>Enter</kbd><span>发送消息</span></div>
          <div className="shortcut-row"><kbd>Enter</kbd><span>换行（可切换）</span></div>
          <div className="shortcut-row"><kbd>Esc</kbd><span>中止生成</span></div>
          <button className="shortcut-toggle" onClick={() => setEnterToSend((v) => !v)}>
            {enterToSend ? "✓ " : ""}Enter 直接发送
          </button>
        </div>
      )}

      {attachments.length > 0 && (
        <div className="attachment-row">
          {attachments.map((a, i) => (
            <div key={i} className="attachment-chip">
              {a.mime.startsWith("image/") ? (
                <img src={a.url} alt={a.filename} />
              ) : (
                <span>{a.filename}</span>
              )}
              <button
                title="移除附件"
                onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="composer">
        <textarea
          ref={textareaRef}
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={disabled ? "正在连接 OpenCode 服务…" : "给 OpenCode 发消息…（Ctrl+V 粘贴，Ctrl+Enter 发送）"}
          rows={1}
          spellCheck={false}
        />
        <div className="composer-actions">
          <button
            className="icon-btn subtle"
            title="添加图片"
            disabled={disabled}
            onClick={pickImage}
          >
            <ImagePlus size={16} />
          </button>
          <button
            className={`icon-btn subtle ${showHints ? "active" : ""}`}
            title="快捷键说明"
            onClick={() => setShowHints((v) => !v)}
          >
            <Keyboard size={16} />
          </button>
          {isRunning ? (
            <button className="send-btn stop" title="中止生成 (Ctrl+C / Esc)" onClick={onAbort}>
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              className="send-btn"
              title="发送 (Ctrl+Enter)"
              disabled={disabled || (!text.trim() && attachments.length === 0)}
              onClick={submit}
            >
              <ArrowUp size={17} />
            </button>
          )}
        </div>
      </div>
      <div className="composer-foot">
        <span>Ctrl+V 粘贴 · Ctrl+C 复制/中止 · Ctrl+Enter 发送</span>
        <span>{enterToSend ? "Enter 发送" : "Enter 换行"}</span>
      </div>
    </div>
  );
}
