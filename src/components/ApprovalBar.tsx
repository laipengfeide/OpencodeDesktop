import { useState } from "react";
import { ShieldQuestion, Check, CheckCheck, X, Send } from "lucide-react";
import type { PermissionRequest, QuestionRequest } from "../types";

interface Props {
  permissions: PermissionRequest[];
  questions: QuestionRequest[];
  onReplyPermission: (id: string, reply: "once" | "always" | "reject") => void;
  onReplyQuestion: (id: string, answers: string[][]) => void;
  onRejectQuestion: (id: string) => void;
}

export function ApprovalBar({
  permissions,
  questions,
  onReplyPermission,
  onReplyQuestion,
  onRejectQuestion,
}: Props) {
  if (permissions.length === 0 && questions.length === 0) return null;
  return (
    <div className="approval-stack">
      {permissions.map((p) => (
        <div key={p.id} className="approval-card">
          <div className="approval-head">
            <ShieldQuestion size={16} />
            <strong>需要权限确认</strong>
            <code>{p.permission}</code>
          </div>
          <div className="approval-patterns">
            {(p.patterns || []).map((pattern, i) => (
              <code key={i}>{pattern}</code>
            ))}
          </div>
          <div className="approval-actions">
            <button className="btn primary" onClick={() => onReplyPermission(p.id, "once")}>
              <Check size={14} /> 允许一次
            </button>
            <button className="btn" onClick={() => onReplyPermission(p.id, "always")}>
              <CheckCheck size={14} /> 始终允许
            </button>
            <button className="btn danger" onClick={() => onReplyPermission(p.id, "reject")}>
              <X size={14} /> 拒绝
            </button>
          </div>
        </div>
      ))}

      {questions.map((q) => (
        <QuestionCard
          key={q.id}
          request={q}
          onSubmit={(answers) => onReplyQuestion(q.id, answers)}
          onCancel={() => onRejectQuestion(q.id)}
        />
      ))}
    </div>
  );
}

function QuestionCard({
  request,
  onSubmit,
  onCancel,
}: {
  request: QuestionRequest;
  onSubmit: (answers: string[][]) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<Record<number, string[]>>({});
  const [custom, setCustom] = useState<Record<number, string>>({});

  const toggle = (index: number, label: string, multiple?: boolean) => {
    setSelected((prev) => {
      const current = prev[index] ?? [];
      if (multiple) {
        return {
          ...prev,
          [index]: current.includes(label)
            ? current.filter((x) => x !== label)
            : [...current, label],
        };
      }
      return { ...prev, [index]: [label] };
    });
  };

  const submit = () => {
    const answers = request.questions.map((_, i) => {
      const base = selected[i] ?? [];
      const customText = (custom[i] ?? "").trim();
      return customText ? [...base, customText] : base;
    });
    onSubmit(answers);
  };

  return (
    <div className="approval-card question">
      <div className="approval-head">
        <ShieldQuestion size={16} />
        <strong>OpenCode 向你提问</strong>
      </div>
      {request.questions.map((q, i) => (
        <div className="question-block" key={q.id ?? i}>
          {q.header && <div className="question-header">{q.header}</div>}
          <div className="question-text">{q.question}</div>
          <div className="question-options">
            {(q.options || []).map((opt) => {
              const active = (selected[i] ?? []).includes(opt.label);
              return (
                <button
                  key={opt.label}
                  className={`option-btn ${active ? "selected" : ""}`}
                  onClick={() => toggle(i, opt.label, q.multiple)}
                >
                  <span className="option-label">{opt.label}</span>
                  {opt.description && <span className="option-desc">{opt.description}</span>}
                </button>
              );
            })}
          </div>
          {q.custom && (
            <input
              className="question-custom"
              value={custom[i] ?? ""}
              onChange={(e) => setCustom((prev) => ({ ...prev, [i]: e.target.value }))}
              placeholder="自定义回答…"
            />
          )}
        </div>
      ))}
      <div className="approval-actions">
        <button className="btn primary" onClick={submit}>
          <Send size={14} /> 提交回答
        </button>
        <button className="btn" onClick={onCancel}>
          <X size={14} /> 取消
        </button>
      </div>
    </div>
  );
}
