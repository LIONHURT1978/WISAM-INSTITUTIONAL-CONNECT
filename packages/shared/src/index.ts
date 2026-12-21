export type UUID = string;

export type AccountStatus = "active" | "disabled";
export type ConversationKind = "direct" | "group" | "department";
export type SyncOperationStatus = "pending" | "accepted" | "rejected" | "conflict";

export interface CurrentUser {
  id: UUID;
  username: string;
  displayName: string;
  departmentId: UUID | null;
  isSuperAdmin: boolean;
  status: AccountStatus;
}

export interface ApiError {
  error: string;
  message?: string;
  requestId?: string;
}

export interface HealthResponse {
  status: "ok" | "ready" | "not_ready";
  service?: string;
  database?: "connected" | "unavailable";
  timestamp?: string;
}

export interface OutboxOperation<TPayload = unknown> {
  id: UUID;
  deviceId: UUID;
  operationType: string;
  payload: TPayload;
  createdAt: string;
  attemptCount: number;
}

export interface MessageDraft {
  id: UUID;
  conversationId: UUID;
  body: string;
  clientCreatedAt: string;
  attachmentIds: UUID[];
}