import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runCli } from '../runCli';
import type { ServerConfig } from '../config';
import { decisionSchema } from '../protocol';
import type { ProviderAdapter } from './types';

export function createCliProvider(config: ServerConfig): ProviderAdapter {
  return { async generate({ system, prompt, context, signal }) {
    const workspace = await mkdtemp(path.join(tmpdir(), 'eight-puzzle-cli-'));
    try {
      if (config.provider === 'codex-cli') {
        const out = path.join(workspace, 'reply.json'), schema = path.join(workspace, 'schema.json');
        await writeFile(schema, JSON.stringify(decisionSchema(context.legalMoves)));
        const args = ['exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--sandbox', 'read-only', '--color', 'never', '-C', workspace, '-o', out, '--output-schema', schema, '-m', config.model];
        if (config.effort && config.effort !== 'default') args.push('-c', `model_reasoning_effort="${config.effort}"`);
        args.push(`${system}\n\n${prompt}\nDo not use tools, commands, files or web search. Return only the puzzle decision.`);
        const result = await runCli({ command: process.env.CODEX_BIN || 'codex', args, cwd: workspace, timeoutMs: 300000, signal });
        if (result.exitCode !== 0) throw new Error('Codex could not complete this move. Check sign-in, model access, or CLI quota, then retry.');
        return await readFile(out, 'utf8').catch(() => '');
      }
      const args = ['-p', prompt, '--model', config.model, '--system-prompt', system, '--tools', '', '--output-format', 'json', '--json-schema', JSON.stringify(decisionSchema(context.legalMoves)), '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'];
      if (config.effort && config.effort !== 'default') args.push('--effort', config.effort);
      const result = await runCli({ command: process.env.CLAUDE_BIN || 'claude', args, cwd: workspace, timeoutMs: 300000, signal });
      if (result.exitCode !== 0) throw new Error('Claude could not complete this move. Check sign-in, model access, or CLI quota, then retry.');
      let parsed: { is_error?: boolean; result?: string; structured_output?: unknown };
      try { parsed = JSON.parse(result.stdout) as typeof parsed; } catch { return result.stdout; }
      if (parsed.is_error) throw new Error('Claude returned an account or model error. Recheck the connection in the UI.');
      return parsed.structured_output ? JSON.stringify(parsed.structured_output) : parsed.result ?? '';
    } finally {
      // mkdtemp owns this exact child directory, never a user-selected path.
      if (path.dirname(workspace) === path.resolve(tmpdir()) && path.basename(workspace).startsWith('eight-puzzle-cli-')) await rm(workspace, { recursive: true, force: true }).catch(() => {});
    }
  } };
}
