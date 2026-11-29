import type { ServerConfig } from '../config';
import { createMockProvider } from './mock';
import { createOpenAICompatibleProvider } from './openaiCompatible';
import type { ProviderAdapter } from './types';
import { createCliProvider } from './cli';
export function createProvider(config: ServerConfig): ProviderAdapter {
  return config.provider === 'mock' ? createMockProvider(config.mockLatencyMs) : config.provider.endsWith('-cli') ? createCliProvider(config) : createOpenAICompatibleProvider(config);
}
