import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { OpenCodeClient, type StreamStatus } from "../api/opencode";
import type {
  ComposerAttachment,
  Message,
  OCEvent,
  OCSession,
  Part,
  PermissionRequest,
  QuestionRequest,
  ServerInfo,
  SessionModel,
} from "../types";

const LS_DIR = "opencode-desktop.directory";
const LS_BIN = "opencode-desktop.bin";
const LS_MODEL = "opencode-desktop.model";

export interface ModelOption {
  providerID: string;
  modelID: string;
  name: string;
}

export function useOpenCode() {
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [client, setClient] = useState<OpenCodeClient | null>(null);
  const [phase, setPhase] = useState<"starting" | "error" | "ready">("starting");
  const [streamStatus, setStreamStatus] = useState<StreamStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [directory, setDirectoryState] = useState<string>(
    () => localStorage.getItem(LS_DIR) || "",
  );
  const [customBin, setCustomBinState] = useState<string>(
    () => localStorage.getItem(LS_BIN) || "",
  );
  const [modelOverride, setModelOverrideState] = useState<SessionModel | null>(() => {
    const raw = localStorage.getItem(LS_MODEL);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SessionModel;
    } catch {
      return null;
    }
  });
  const [models, setModels] = useState<ModelOption[]>([]);
  const [sessions, setSessions] = useState<OCSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [permissions, setPermissions] = useState<PermissionRequest[]>([]);
  const [questions, setQuestions] = useState<QuestionRequest[]>([]);
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);

  const clientRef = useRef<OpenCodeClient | null>(null);
  const directoryRef = useRef(directory);
  const activeSessionRef = useRef(activeSessionId);
  const sessionsRef = useRef(sessions);
  const disconnectRef = useRef<(() => void) | null>(null);

  directoryRef.current = directory;
  activeSessionRef.current = activeSessionId;
  sessionsRef.current = sessions;
  clientRef.current = client;

  const setDirectory = useCallback((value: string) => {
    directoryRef.current = value;
    setDirectoryState(value);
    localStorage.setItem(LS_DIR, value);
  }, []);

  const setCustomBin = useCallback((value: string) => {
    setCustomBinState(value);
    localStorage.setItem(LS_BIN, value);
  }, []);

  const setModelOverride = useCallback((value: SessionModel | null) => {
    setModelOverrideState(value);
    if (value) localStorage.setItem(LS_MODEL, JSON.stringify(value));
    else localStorage.removeItem(LS_MODEL);
  }, []);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((cur) => (cur === text ? null : cur)), 4000);
  }, []);

  const refreshSessions = useCallback(async (dir?: string): Promise<OCSession[]> => {
    const c = clientRef.current;
    if (!c) return [];
    try {
      const list = await c.listSessions((dir ?? directoryRef.current) || undefined);
      setSessions(list);
      return list;
    } catch (err) {
      console.warn("[opencode] list sessions failed", err);
      return [];
    }
  }, []);

  const loadMessages = useCallback(async (sessionID: string, dir?: string) => {
    const c = clientRef.current;
    if (!c) return;
    setLoadingMessages(true);
    try {
      const list = await c.listMessages(sessionID, (dir ?? directoryRef.current) || undefined);
      setMessages(list);
    } catch (err) {
      setError(`加载消息失败：${String(err)}`);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const loadModels = useCallback(async () => {
    const c = clientRef.current;
    if (!c) return;
    try {
      const cfg = await c.getConfig();
      const opts: ModelOption[] = [];
      if (cfg.provider) {
        for (const [providerID, p] of Object.entries(cfg.provider)) {
          const models = (p as any)?.models ?? {};
          for (const [key, m] of Object.entries(models)) {
            opts.push({
              providerID,
              modelID: key,
              name: (m as any)?.name || key,
            });
          }
        }
      }
      // Also read the current default model from config if available.
      const defaultModel = (cfg as any).model as string | undefined;
      if (defaultModel?.includes("/")) {
        const [providerID, ...rest] = defaultModel.split("/");
        const modelID = rest.join("/");
        if (!opts.some((o) => o.providerID === providerID && o.modelID === modelID)) {
          opts.unshift({ providerID, modelID, name: defaultModel });
        }
      }
      setModels(opts);
    } catch (err) {
      console.warn("[opencode] load config failed", err);
    }
  }, []);

  const handleEvent = useCallback(
    (event: OCEvent, eventDirectory?: string) => {
      const { type, properties: p } = event;
      const dir = directoryRef.current;
      const activeID = activeSessionRef.current;

      switch (type) {
        case "session.created":
        case "session.updated": {
          const s = p.session as OCSession | undefined;
          if (!s) break;
          if (dir && eventDirectory && eventDirectory.toLowerCase() !== dir.toLowerCase()) {
            break;
          }
          setSessions((prev) => {
            const idx = prev.findIndex((x) => x.id === s.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = { ...next[idx], ...s };
              return next;
            }
            return [s, ...prev];
          });
          break;
        }
        case "session.deleted": {
          const id = (p.sessionID ?? p.id) as string | undefined;
          if (!id) break;
          setSessions((prev) => prev.filter((x) => x.id !== id));
          if (activeID === id) {
            setActiveSessionId(null);
            setMessages([]);
          }
          break;
        }
        case "session.status": {
          const sid = p.sessionID as string | undefined;
          const status = p.status as { type?: string } | undefined;
          if (sid) {
            setRunning((prev) => ({ ...prev, [sid]: status?.type !== "idle" }));
          }
          break;
        }
        case "session.idle": {
          const sid = p.sessionID as string | undefined;
          if (sid) {
            setRunning((prev) => ({ ...prev, [sid]: false }));
            if (sid === activeSessionRef.current) {
              void loadMessages(sid);
            }
          }
          break;
        }
        case "session.error": {
          const err = p.error as { message?: string; data?: { message?: string } } | undefined;
          const sid = p.sessionID as string | undefined;
          if (sid) setRunning((prev) => ({ ...prev, [sid]: false }));
          showNotice(`OpenCode 错误：${err?.data?.message || err?.message || "未知错误"}`);
          break;
        }
        case "message.updated": {
          const info = p.info as Message["info"] | undefined;
          if (!info || info.sessionID !== activeID) break;
          setMessages((prev) => {
            const base = info.role === "user" ? stripLocalOptimistic(prev) : prev;
            const idx = base.findIndex((m) => m.info.id === info.id);
            if (idx >= 0) {
              const next = [...base];
              next[idx] = { ...next[idx], info };
              return next;
            }
            return [...base, { info, parts: [] }];
          });
          break;
        }
        case "message.removed": {
          const id = (p.messageID ?? p.id) as string | undefined;
          if (!id || p.sessionID !== activeID) break;
          setMessages((prev) => prev.filter((m) => m.info.id !== id));
          break;
        }
        case "message.part.updated": {
          const part = p.part as Part | undefined;
          if (!part || part.sessionID !== activeID) break;
          setMessages((prev) => upsertPart(stripLocalOptimistic(prev), part));
          break;
        }
        case "message.part.delta": {
          const { sessionID, messageID, partID, field, delta } = p as {
            sessionID?: string;
            messageID?: string;
            partID?: string;
            field?: string;
            delta?: string;
          };
          if (!sessionID || sessionID !== activeID || !messageID || !partID || !delta) break;
          setMessages((prev) => appendDelta(prev, messageID, partID, field ?? "text", delta));
          break;
        }
        case "message.part.removed": {
          const partID = (p.partID ?? p.part?.id ?? p.id) as string | undefined;
          if (!partID || p.sessionID !== activeID) break;
          setMessages((prev) =>
            prev.map((m) => ({
              ...m,
              parts: m.parts.filter((part) => part.id !== partID),
            })),
          );
          break;
        }
        case "permission.asked": {
          const req = p as unknown as PermissionRequest;
          if (!req.id) break;
          setPermissions((prev) =>
            prev.some((x) => x.id === req.id) ? prev : [...prev, req],
          );
          break;
        }
        case "permission.replied": {
          const id = (p.requestID ?? p.id) as string | undefined;
          if (id) setPermissions((prev) => prev.filter((x) => x.id !== id));
          break;
        }
        case "question.asked": {
          const req = p as unknown as QuestionRequest;
          if (!req.id) break;
          setQuestions((prev) =>
            prev.some((x) => x.id === req.id) ? prev : [...prev, req],
          );
          break;
        }
        case "question.replied":
        case "question.rejected": {
          const id = (p.requestID ?? p.id) as string | undefined;
          if (id) setQuestions((prev) => prev.filter((x) => x.id !== id));
          break;
        }
        case "file.edited": {
          const file = p.file as string | undefined;
          if (file) showNotice(`文件已更新：${file}`);
          break;
        }
        default:
          break;
      }
    },
    [loadMessages, showNotice],
  );

  const bootstrap = useCallback(async () => {
    setPhase("starting");
    setError(null);
    try {
      const info = await invoke<ServerInfo>("start_server", {
        explicitBin: customBin.trim() || null,
      });
      setServerInfo(info);
      const c = new OpenCodeClient(info.baseUrl);
      setClient(c);
      clientRef.current = c;

      disconnectRef.current?.();
      disconnectRef.current = c.connectEvents(handleEvent, setStreamStatus);

      const list = await refreshSessions();
      await loadModels();

      // Restore last session or pick the most recently updated one.
      const saved = localStorage.getItem("opencode-desktop.session");
      const chosen =
        list.find((s) => s.id === saved) ??
        list.find((s) => s.directory.toLowerCase() === directoryRef.current.toLowerCase()) ??
        list[0];
      if (chosen) {
        setActiveSessionId(chosen.id);
        activeSessionRef.current = chosen.id;
        void loadMessages(chosen.id);
      }
      setPhase("ready");
    } catch (err) {
      setError(String(err));
      setPhase("error");
    }
  }, [customBin, handleEvent, loadMessages, loadModels, refreshSessions]);

  useEffect(() => {
    void bootstrap();
    return () => {
      disconnectRef.current?.();
    };
    // Bootstrap only on explicit restart / bin change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectSession = useCallback(
    (id: string) => {
      setActiveSessionId(id);
      activeSessionRef.current = id;
      localStorage.setItem("opencode-desktop.session", id);
      setPermissions([]);
      setQuestions([]);
      void loadMessages(id);
    },
    [loadMessages],
  );

  const createNewSession = useCallback(async () => {
    const c = clientRef.current;
    if (!c) return null;
    try {
      const session = await c.createSession({
        directory: directory || undefined,
        model: modelOverride ?? undefined,
      });
      setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)]);
      selectSession(session.id);
      return session;
    } catch (err) {
      setError(`创建会话失败：${String(err)}`);
      return null;
    }
  }, [directory, modelOverride, selectSession]);

  const deleteSession = useCallback(
    async (id: string) => {
      const c = clientRef.current;
      if (!c) return;
      try {
        await c.deleteSession(id, directory || undefined);
        setSessions((prev) => prev.filter((s) => s.id !== id));
        if (activeSessionRef.current === id) {
          setActiveSessionId(null);
          activeSessionRef.current = null;
          setMessages([]);
          localStorage.removeItem("opencode-desktop.session");
        }
      } catch (err) {
        setError(`删除会话失败：${String(err)}`);
      }
    },
    [directory],
  );

  const send = useCallback(
    async (text: string, attachments: ComposerAttachment[] = []) => {
      const c = clientRef.current;
      if (!c || (!text.trim() && attachments.length === 0) || sending) return;
      setSending(true);
      setError(null);
      try {
        let sid = activeSessionRef.current;
        if (!sid) {
          const created = await createNewSession();
          if (!created) return;
          sid = created.id;
        }
        const parts: ({ type: "text"; text: string } | ComposerAttachment)[] = [];
        if (text.trim()) parts.push({ type: "text", text });
        parts.push(...attachments);

        // Optimistic user bubble; authoritative message arrives on SSE.
        const optimisticID = `local_${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            info: {
              id: optimisticID,
              sessionID: sid!,
              role: "user",
              time: { created: Date.now() },
            },
            parts: [
              ...(text.trim() ? [{ id: `${optimisticID}_t`, sessionID: sid!, messageID: optimisticID, type: "text" as const, text }] : []),
              ...attachments.map((a, i) => ({
                id: `${optimisticID}_f${i}`,
                sessionID: sid!,
                messageID: optimisticID,
                type: "file" as const,
                mime: a.mime,
                filename: a.filename,
                url: a.url,
              })),
            ],
          },
        ]);

        await c.sendPrompt(sid, parts, {
          directory: directory || undefined,
          model: modelOverride
            ? { providerID: modelOverride.providerID, modelID: modelOverride.id }
            : undefined,
        });
        setRunning((prev) => ({ ...prev, [sid!]: true }));
      } catch (err) {
        setError(`发送失败：${String(err)}`);
      } finally {
        setSending(false);
      }
    },
    [createNewSession, directory, modelOverride, sending],
  );

  const abort = useCallback(async () => {
    const c = clientRef.current;
    const sid = activeSessionRef.current;
    if (!c || !sid) return;
    try {
      await c.abort(sid, directory || undefined);
      setRunning((prev) => ({ ...prev, [sid]: false }));
      showNotice("已中止当前生成");
    } catch (err) {
      setError(`中止失败：${String(err)}`);
    }
  }, [directory, showNotice]);

  const replyPermission = useCallback(
    async (id: string, reply: "once" | "always" | "reject") => {
      const c = clientRef.current;
      if (!c) return;
      setPermissions((prev) => prev.filter((x) => x.id !== id));
      try {
        await c.replyPermission(id, reply, directory || undefined);
      } catch (err) {
        setError(`权限响应失败：${String(err)}`);
      }
    },
    [directory],
  );

  const replyQuestion = useCallback(
    async (id: string, answers: string[][]) => {
      const c = clientRef.current;
      if (!c) return;
      setQuestions((prev) => prev.filter((x) => x.id !== id));
      try {
        await c.replyQuestion(id, answers, directory || undefined);
      } catch (err) {
        setError(`问题回复失败：${String(err)}`);
      }
    },
    [directory],
  );

  const rejectQuestion = useCallback(
    async (id: string) => {
      const c = clientRef.current;
      if (!c) return;
      setQuestions((prev) => prev.filter((x) => x.id !== id));
      try {
        await c.rejectQuestion(id, directory || undefined);
      } catch (err) {
        setError(`问题取消失败：${String(err)}`);
      }
    },
    [directory],
  );

  const pickDirectory = useCallback(async () => {
    try {
      const picked = await invoke<string | null>("pick_directory", {
        initial: directory || null,
      });
      if (picked) {
        setDirectory(picked);
        const list = await refreshSessions(picked);
        const match = list.find((s) => s.directory.toLowerCase() === picked.toLowerCase());
        if (match) selectSession(match.id);
        else {
          setActiveSessionId(null);
          activeSessionRef.current = null;
          setMessages([]);
        }
      }
    } catch (err) {
      setError(`选择目录失败：${String(err)}`);
    }
  }, [directory, refreshSessions, selectSession, setDirectory]);

  const restartServer = useCallback(async () => {
    disconnectRef.current?.();
    disconnectRef.current = null;
    try {
      await invoke("stop_server");
    } catch {
      // ignore
    }
    await bootstrap();
  }, [bootstrap]);

  return {
    serverInfo,
    phase,
    streamStatus,
    error,
    notice,
    setError,
    directory,
    setDirectory,
    pickDirectory,
    customBin,
    setCustomBin,
    modelOverride,
    setModelOverride,
    models,
    sessions,
    activeSessionId,
    messages,
    permissions,
    questions,
    running,
    loadingMessages,
    sending,
    selectSession,
    createNewSession,
    deleteSession,
    send,
    abort,
    replyPermission,
    replyQuestion,
    rejectQuestion,
    restartServer,
    isRunning: Boolean(activeSessionId && running[activeSessionId]),
  };
}

function stripLocalOptimistic(messages: Message[]): Message[] {
  return messages.some((m) => m.info.id.startsWith("local_"))
    ? messages.filter((m) => !m.info.id.startsWith("local_"))
    : messages;
}

function upsertPart(messages: Message[], part: Part): Message[] {
  let found = false;
  const next = messages.map((m) => {
    if (m.info.id !== part.messageID) return m;
    found = true;
    const idx = m.parts.findIndex((p) => p.id === part.id);
    const parts = [...m.parts];
    if (idx >= 0) parts[idx] = part;
    else parts.push(part);
    return { ...m, parts };
  });
  if (found) return next;
  return [
    ...next,
    {
      info: {
        id: part.messageID,
        sessionID: part.sessionID,
        role: "assistant",
        time: { created: Date.now() },
      },
      parts: [part],
    },
  ];
}

function appendDelta(
  messages: Message[],
  messageID: string,
  partID: string,
  field: string,
  delta: string,
): Message[] {
  let found = false;
  const next = messages.map((m) => {
    if (m.info.id !== messageID) return m;
    found = true;
    const idx = m.parts.findIndex((p) => p.id === partID);
    const parts = [...m.parts];
    if (idx >= 0) {
      const existing = parts[idx] as any;
      parts[idx] = {
        ...existing,
        [field]: (existing[field] ?? "") + delta,
      };
    } else {
      parts.push({
        id: partID,
        sessionID: m.info.sessionID,
        messageID,
        type: field === "text" ? "text" : "reasoning",
        [field]: delta,
      } as Part);
    }
    return { ...m, parts };
  });
  if (found) return next;
  return [
    ...next,
    {
      info: {
        id: messageID,
        sessionID: activeSessionRefSafe(messages),
        role: "assistant",
        time: { created: Date.now() },
      },
      parts: [
        {
          id: partID,
          sessionID: activeSessionRefSafe(messages),
          messageID,
          type: "text",
          text: delta,
        },
      ],
    },
  ];
}

function activeSessionRefSafe(messages: Message[]): string {
  return messages[0]?.info.sessionID ?? "";
}
