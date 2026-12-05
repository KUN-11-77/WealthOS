/** Mirrors core/src/infrastructure/intelligence.ts IntelligenceResult (frontend copy keeps
 *  node built-ins out of the browser type-check graph). */
export type AiCitation = { sourceId: string; quote: string; url: string; source: string };

export type AiResult = {
  status: 'ok' | 'insufficient' | 'unconfigured' | 'invalid' | 'error';
  answer: string | null;
  citations: AiCitation[];
  unknowns: string[];
  warnings: string[];
  prompt: { id: string; version: number };
  usage?: { promptTokens: number; completionTokens: number; costUsd: number };
  message?: string;
};
