export type AIUsageScope =
  | "chat"
  | "hint"
  | "explain"
  | "quiz_generation"
  | "adjustment";

export interface AIChatSummary {
  id: string;
  quiz: string | null;
  scope: AIUsageScope;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AIChatConversation extends AIChatSummary {
  messages: {
    message_id: string;
    role: string;
    content: unknown;
    model: string | null;
    order: number;
    created_at: string;
  }[];
}
