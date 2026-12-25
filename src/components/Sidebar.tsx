import { useMemo, useState } from "react";
import { Plus, FolderOpen, Trash2, Search, MessageSquare, Loader2 } from "lucide-react";
import type { OCSession } from "../types";

interface Props {
  sessions: OCSession[];
  activeSessionId: string | null;
  directory: string;
  running: Record<string, boolean>;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onPickDirectory: () => void;
}

export function Sidebar({
  sessions,
  activeSessionId,
  directory,
  running,
  onSelect,
  onCreate,
  onDelete,
  onPickDirectory,
}: Props) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...sessions]
      .filter((s) => !q || (s.title || s.slug || s.id).toLowerCase().includes(q))
      .sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0));
  }, [sessions, query]);

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="brand">
          <span className="brand-logo">&gt;_</span>
          <span className="brand-name">OpenCode</span>
          <span className="brand-tag">Desktop</span>
        </div>
        <button className="new-session-btn" onClick={onCreate} title="新建会话">
          <Plus size={15} />
          <span>新建会话</span>
        </button>

        <button className="directory-btn" onClick={onPickDirectory} title="切换工作目录">
          <FolderOpen size={14} />
          <span className="directory-text">{directory || "选择工作目录"}</span>
        </button>

        <div className="search-box">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索会话…"
          />
        </div>
      </div>

      <div className="session-list">
        {filtered.length === 0 && (
          <div className="session-empty">
            <MessageSquare size={18} />
            <span>{query ? "没有匹配的会话" : "还没有会话"}</span>
          </div>
        )}
        {filtered.map((s) => {
          const active = s.id === activeSessionId;
          return (
            <div
              key={s.id}
              className={`session-item ${active ? "active" : ""}`}
              onClick={() => onSelect(s.id)}
            >
              <div className="session-line">
                <span className="session-title">{s.title || s.slug || "新会话"}</span>
                {running[s.id] ? (
                  <Loader2 size={13} className="spin session-busy" />
                ) : null}
                <button
                  className="session-del"
                  title="删除会话"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(s.id);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="session-sub">
                <span className="session-path">{s.path || s.directory || "global"}</span>
                {s.model?.id && <span className="session-model">{s.model.id}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
