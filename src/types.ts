export interface ServerInfo {
  baseUrl: string;
  binPath: string;
  version: string | null;
  logs: string[];
}

export interface SessionModel {
  providerID: string;
  id: string;
  variant?: string;
}

export interface OCSession {
  id: string;
  slug: string;
  projectID: string;
  directory: string;
  path: string;
  parentID?: string;
  title: string;
  agent?: string;
  model?: SessionModel;
  cost?: number;
  tokens?: {
    input: number;
    output: number;
    reasoning: number;
    cache: { read: number; write: number };
  };
  time: { created: number; updated: number };
}

export interface MessageInfo {
  id: string;
  sessionID: string;
  role: "user" | "assistant";
  time: { created: number; completed?: number };
  agent?: string;
  model?: { providerID: string; modelID: string };
  modelID?: string;
  providerID?: string;
  cost?: number;
  tokens?: { input: number; output: number; reasoning: number };
  error?: { name?: string; message?: string; data?: { message?: string } } | null;
  finish?: string;
}

export interface TextPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "text";
  text: string;
  synthetic?: boolean;
  ignored?: boolean;
}

export interface ReasoningPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "reasoning";
  text: string;
}

export interface FilePart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "file";
  mime: string;
  filename?: string;
  url: string;
}

export interface ToolPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: "tool";
  callID: string;
  tool: string;
  state: {
    status: "pending" | "running" | "completed" | "error";
    input?: Record<string, unknown>;
    output?: string;
    title?: string;
    metadata?: Record<string, unknown>;
    error?: string;
    time?: { start: number; end?: number };
  };
}

export interface OtherPart {
  id: string;
  sessionID: string;
  messageID: string;
  type: string;
  [key: string]: unknown;
}

export type Part = TextPart | ReasoningPart | FilePart | ToolPart | OtherPart;

export interface Message {
  info: MessageInfo;
  parts: Part[];
}

export interface PermissionRequest {
  id: string;
  sessionID: string;
  permission: string;
  patterns: string[];
  metadata: Record<string, unknown>;
  always: string[];
  tool?: { messageID: string; callID: string };
}

export interface QuestionInfo {
  id: string;
  header?: string;
  question: string;
  options: { label: string; description?: string; suggested?: boolean }[];
  multiple?: boolean;
  custom?: boolean;
}

export interface QuestionRequest {
  id: string;
  sessionID: string;
  questions: QuestionInfo[];
}

export interface OCEvent {
  id?: string;
  type: string;
  properties: Record<string, any>;
}

export interface ProviderInfo {
  id: string;
  name: string;
  source?: string;
  models: Record<string, { id: string; name?: string }>;
}

export interface ConfigInfo {
  model?: string;
  provider?: Record<string, unknown>;
  agent?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ComposerAttachment {
  id?: string;
  type: "file";
  mime: string;
  filename: string;
  url: string;
}
