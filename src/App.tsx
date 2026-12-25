import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Settings,
  RefreshCw,
  Wifi,
  WifiOff,
  FolderOpen,
  X,
  AlertCircle,
  Info,
} from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { MessageView } from "./components/MessageView";
import { Composer } from "./components/Composer";
import { ApprovalBar } from "./components/ApprovalBar";
import { useOpenCode } from "./hooks/useOpenCode";

export default function App() {
  const oc = useOpenCode();
  const [showSettings, setShowSettings] = useState(false);
  const [binInput, setBinInput] = useState(oc.customBin);
  const [detectedBin, setDetectedBin] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setBinInput(oc.customBin);
  }, [oc.customBin, showSettings]);

  useEffect(() => {
    if (oc.notice) {
      setNotice(oc.notice);
      const t = window.setTimeout(() => setNotice(null), 4000);
      return () => window.clearTimeout(t);
    }
  }, [oc.notice]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [oc.messages, oc.permissions, oc.questions]);

  const probe = async () => {
    try {
      const found = await invoke<string | null>("probe_opencode", {
        explicitBin: binInput.trim() || null,
      });
      setDetectedBin(found);
    } catch (err) {
      setDetectedBin(`检测失败：${String(err)}`);
    }
  };

  const saveSettings = async () => {
    const changed = binInput.trim() !== oc.customBin;
    oc.setCustomBin(binInput.trim());
    setShowSettings(false);
    if (changed) await oc.restartServer();
  };

  const activeSession = oc.sessions.find((s) => s.id === oc.activeSessionId);
  const connected = oc.phase === "ready" && oc.streamStatus === "connected";

  return (
    <div className="app-shell">
      <Sidebar
        sessions={oc.sessions}
        activeSessionId={oc.activeSessionId}
        directory={oc.directory}
        running={oc.running}
        onSelect={oc.selectSession}
        onCreate={() => void oc.createNewSession()}
        onDelete={(id) => void oc.deleteSession(id)}
        onPickDirectory={() => void oc.pickDirectory()}
      />

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <span className="topbar-title">{activeSession?.title || "新会话"}</span>
            <button className="topbar-dir" onClick={() => void oc.pickDirectory()} title="切换工作目录">
              <FolderOpen size={13} />
              <span>{activeSession?.directory || oc.directory || "未选择目录"}</span>
            </button>
          </div>

          <div className="topbar-right">
            <select
              className="model-select"
              value={
                oc.modelOverride
                  ? `${oc.modelOverride.providerID}/${oc.modelOverride.id}`
                  : ""
              }
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  oc.setModelOverride(null);
                  return;
                }
                const idx = val.indexOf("/");
                oc.setModelOverride({
                  providerID: val.slice(0, idx),
                  id: val.slice(idx + 1),
                });
              }}
              title="选择发送时使用的模型"
            >
              <option value="">默认模型</option>
              {oc.models.map((m) => (
                <option key={`${m.providerID}/${m.modelID}`} value={`${m.providerID}/${m.modelID}`}>
                  {m.providerID} / {m.name}
                </option>
              ))}
            </select>

            <span className={`status-pill ${connected ? "ok" : "off"}`}>
              {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
              <span>
                {oc.phase === "starting"
                  ? "启动服务中"
                  : oc.phase === "error"
                    ? "连接失败"
                    : oc.streamStatus === "connected"
                      ? `已连接${oc.serverInfo?.version ? ` · v${oc.serverInfo.version}` : ""}`
                      : "重连中"}
              </span>
            </span>

            <button className="icon-btn" title="重启 opencode 服务" onClick={() => void oc.restartServer()}>
              <RefreshCw size={15} />
            </button>
            <button className="icon-btn" title="设置" onClick={() => setShowSettings(true)}>
              <Settings size={15} />
            </button>
          </div>
        </header>

        {(oc.error || notice) && (
          <div className={`banner ${oc.error ? "error" : "info"}`}>
            {oc.error ? <AlertCircle size={15} /> : <Info size={15} />}
            <span className="banner-text">{oc.error || notice}</span>
            <button onClick={() => { oc.setError(null); setNotice(null); }} title="关闭">
              <X size={14} />
            </button>
          </div>
        )}

        <div className="scroll-area" ref={scrollRef}>
          <MessageView messages={oc.messages} loading={oc.loadingMessages} onNotice={setNotice} />
        </div>

        <div className="bottom-area">
          <ApprovalBar
            permissions={oc.permissions}
            questions={oc.questions}
            onReplyPermission={(id, reply) => void oc.replyPermission(id, reply)}
            onReplyQuestion={(id, answers) => void oc.replyQuestion(id, answers)}
            onRejectQuestion={(id) => void oc.rejectQuestion(id)}
          />
          <Composer
            onSend={(text, attachments) => void oc.send(text, attachments)}
            onAbort={() => void oc.abort()}
            isRunning={oc.isRunning}
            disabled={oc.phase !== "ready"}
            onNotice={setNotice}
          />
        </div>
      </main>

      {showSettings && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>设置</h3>
              <button className="icon-btn" onClick={() => setShowSettings(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="field">
              <label>opencode 可执行文件路径（留空则自动检测）</label>
              <div className="field-row">
                <input
                  value={binInput}
                  onChange={(e) => setBinInput(e.target.value)}
                  placeholder="例如 D:\\Tools\\nvm\\v22.13.1\\node_modules\\opencode-ai\\bin\\opencode.exe"
                />
                <button className="btn" onClick={() => void probe()}>检测</button>
              </div>
              {detectedBin && <div className="field-hint">检测到：{detectedBin}</div>}
              <div className="field-hint muted">
                当前服务：{oc.serverInfo?.binPath || "未启动"}
              </div>
            </div>

            <div className="field">
              <label>工作目录</label>
              <div className="field-row">
                <input value={oc.directory} readOnly placeholder="尚未选择" />
                <button className="btn" onClick={() => void oc.pickDirectory()}>选择</button>
              </div>
            </div>

            <div className="modal-foot">
              <button className="btn" onClick={() => setShowSettings(false)}>取消</button>
              <button className="btn primary" onClick={() => void saveSettings()}>保存并重启服务</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
