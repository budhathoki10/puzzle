import type { DecisionContext } from '../protocol';
export interface GenerateRequest { system: string; prompt: string; context: DecisionContext; signal: AbortSignal }
/** Providers return text only. They cannot modify a run or access the A* benchmark. */
export interface ProviderAdapter { generate(request: GenerateRequest): Promise<string> }
