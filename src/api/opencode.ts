import type {
  ComposerAttachment,
  ConfigInfo,
  Message,
  OCEvent,
  OCSession,
  PermissionRequest,
  ProviderInfo,
  QuestionRequest,
  SessionModel,
} from "../types";

export type StreamStatus = "connecting" | "connected" | "disconnected";

function encodeDir(directory?: string): string {
  if (!directory) return "";
  return `?directory=${encodeURIComponent(directory)}`;
}

export class OpenCodeClient {
  readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(baseUrl: string, password?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.headers = { "Content-Type": "application/json" };
    if (password) {
      this.headers["Authorization"] = `Basic ${btoa(`opencode:${password}`)}`;
    }
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { ...this.headers, ...(init?.headers ?? {}) },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      let detail = body;
      try {
        const parsed = JSON.parse(body);
        detail = parsed?.message || parsed?.error?.data?.message || body;
      } catch {
        // keep raw body
      }
      throw new Error(`HTTP ${res.status}: ${detail || res.statusText}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  health() {
    return this.request<{ healthy: boolean; version: string }>("/global/health");
  }

  getConfig() {
    return this.request<ConfigInfo>("/global/config");
  }

  listProviders() {
    return this.request<{ providers: ProviderInfo[] }>("/config/providers");
  }

  listSessions(directory?: string) {
    return this.request<OCSession[]>(`/session${encodeDir(directory)}`);
  }

  createSession(options: {
    directory?: string;
    title?: string;
    agent?: string;
    model?: SessionModel;
  }) {
    return this.request<OCSession>(`/session${encodeDir(options.directory)}`, {
      method: "POST",
      body: JSON.stringify({
        ...(options.title ? { title: options.title } : {}),
        ...(options.agent ? { agent: options.agent } : {}),
        ...(options.model ? { model: options.model } : {}),
      }),
    });
  }

  deleteSession(sessionID: string, directory?: string) {
    return this.request<boolean>(
      `/session/${encodeURIComponent(sessionID)}${encodeDir(directory)}`,
      { method: "DELETE" },
    );
  }

  listMessages(sessionID: string, directory?: string) {
    return this.request<Message[]>(
      `/session/${encodeURIComponent(sessionID)}/message${encodeDir(directory)}`,
    );
  }

  sendPrompt(
    sessionID: string,
    parts: ({ type: "text"; text: string } | ComposerAttachment)[],
    options?: {
      directory?: string;
      model?: { providerID: string; modelID: string };
      agent?: string;
    },
  ) {
    return this.request<void>(
      `/session/${encodeURIComponent(sessionID)}/prompt_async${encodeDir(options?.directory)}`,
      {
        method: "POST",
        body: JSON.stringify({
          parts,
          ...(options?.model ? { model: options.model } : {}),
          ...(options?.agent ? { agent: options.agent } : {}),
        }),
      },
    );
  }

  abort(sessionID: string, directory?: string) {
    return this.request<boolean>(
      `/session/${encodeURIComponent(sessionID)}/abort${encodeDir(directory)}`,
      { method: "POST" },
    );
  }

  replyPermission(requestID: string, reply: "once" | "always" | "reject", directory?: string) {
    return this.request<boolean>(
      `/permission/${encodeURIComponent(requestID)}/reply${encodeDir(directory)}`,
      {
        method: "POST",
        body: JSON.stringify({ reply }),
      },
    );
  }

  replyQuestion(requestID: string, answers: string[][], directory?: string) {
    return this.request<boolean>(
      `/question/${encodeURIComponent(requestID)}/reply${encodeDir(directory)}`,
      {
        method: "POST",
        body: JSON.stringify({ answers }),
      },
    );
  }

  rejectQuestion(requestID: string, directory?: string) {
    return this.request<boolean>(
      `/question/${encodeURIComponent(requestID)}/reject${encodeDir(directory)}`,
      { method: "POST" },
    );
  }

  /** Subscribe to the global SSE stream with automatic reconnect. */
  connectEvents(
    onEvent: (event: OCEvent, directory?: string) => void,
    onStatus: (status: StreamStatus) => void,
  ): () => void {
    let controller: AbortController | null = null;
    let closed = false;
    let retry = 0;

    const connect = async () => {
      while (!closed) {
        onStatus(retry === 0 ? "connecting" : "connecting");
        controller = new AbortController();
        try {
          const res = await fetch(`${this.baseUrl}/global/event`, {
            headers: { Accept: "text/event-stream" },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);

          retry = 0;
          onStatus("connected");
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (!closed) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const rawLine of lines) {
              const line = rawLine.trimEnd();
              if (!line.startsWith("data:")) continue;
              const data = line.slice(5).trim();
              if (!data) continue;
              try {
                const parsed = JSON.parse(data);
                const envelope = parsed.payload ?? parsed;
                if (envelope?.type) {
                  onEvent(
                    {
                      id: envelope.id,
                      type: envelope.type,
                      properties: envelope.properties ?? {},
                    },
                    parsed.directory,
                  );
                }
              } catch {
                // ignore malformed event frames
              }
            }
          }
        } catch (err) {
          if (closed) break;
          console.warn("[opencode] SSE disconnected:", err);
        }
        if (closed) break;
        onStatus("disconnected");
        retry = Math.min(retry + 1, 5);
        await new Promise((r) => setTimeout(r, 400 * retry));
      }
    };

    void connect();

    return () => {
      closed = true;
      controller?.abort();
    };
  }
}

export function normalizeEvent(event: OCEvent): OCEvent {
  // `/global/event` wraps events under `payload`; `/event` sends them directly.
  if ((event as any).payload) {
    return (event as any).payload as OCEvent;
  }
  return event;
}

export type { PermissionRequest, QuestionRequest };
