import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  codexSharedInstructionsConfig,
  readSharedAgentInstructions,
  sharedAgentInstructionsForPrompt,
} from '../src/agent-instructions.js';
import { dataPath } from '../src/config/instance.js';
import {
  buildDockerLaunchCommand,
  buildRemoteLaunchCommand,
  buildSpawnCommand,
  renderRemoteCliCommand,
} from '../src/tmux-manager.js';
import { SettingsUpdateSchema } from '../src/web/schemas.js';
import type { SessionDocker, SessionRemote } from '../src/types.js';

const sessionId = '11111111-2222-3333-4444-555555555555';
const sharedAgentInstructions = [
  '# Shared instructions',
  'Keep the case\'s existing rules. Use "$EXAMPLE" and `literal` in the docs. 📝',
].join('\n');

const remote: SessionRemote = {
  hostId: 'fixture',
  label: 'Fixture',
  host: 'example.test',
  username: 'agent',
  remotePath: '/work',
};

const docker: SessionDocker = {
  hostId: 'fixture',
  label: 'Fixture',
  containerName: 'fixture',
  containerWorkdir: '/work',
  engine: 'docker',
  image: 'fixture',
  owned: false,
};

function dockerCommand(mode: 'claude' | 'codex' | 'opencode', options: SessionDocker = docker): string {
  return buildDockerLaunchCommand({
    mode,
    docker: options,
    sessionId,
    sharedAgentInstructions,
    createContext: {
      docker: options,
      sessionId,
      instance: 'default',
      userArgs: [],
      credentialMounts: [],
      extraMounts: [],
      envCreate: {},
      addHostGateway: false,
      gatewayAlias: 'host.docker.internal',
    },
    execEnv: {},
    execEnvNames: [],
  });
}

describe('shared agent instructions', () => {
  it('validates Markdown and reads each saved edit without caching', async () => {
    const file = dataPath('settings.json');
    await mkdir(dirname(file), { recursive: true });
    await expect(readSharedAgentInstructions('codex')).resolves.toBeUndefined();

    const payload = SettingsUpdateSchema.parse({ sharedAgentInstructions });
    await writeFile(file, JSON.stringify(payload));
    await expect(readSharedAgentInstructions('codex')).resolves.toBe(sharedAgentInstructions);
    await expect(readSharedAgentInstructions('claude')).resolves.toBe(sharedAgentInstructions);
    await expect(readSharedAgentInstructions('opencode')).resolves.toBe(sharedAgentInstructions);
    await expect(readSharedAgentInstructions('shell')).resolves.toBeUndefined();

    for (const value of ['', 'a'.repeat(4001), 'bad\0value', '\ud800']) {
      await writeFile(file, JSON.stringify({ sharedAgentInstructions: value }));
      await expect(readSharedAgentInstructions('codex')).resolves.toBeUndefined();
      expect(SettingsUpdateSchema.safeParse({ sharedAgentInstructions: value }).success).toBe(value === '');
    }
  });

  it('passes the exact text as one native argument in local Codex and Claude launches', () => {
    for (const mode of ['codex', 'claude'] as const) {
      const command = buildSpawnCommand({ mode, sessionId, sharedAgentInstructions, claudeMode: 'normal' });
      // Stub only the CLI. The real shell still parses the generated command.
      const args = execFileSync('sh', ['-c', `${mode}() { printf '%s\\0' "$@"; }; ${command}`], {
        encoding: 'utf8',
      }).split('\0');
      if (mode === 'codex') {
        expect(args).toEqual(['--config', codexSharedInstructionsConfig(sharedAgentInstructions), '']);
      } else {
        expect(args).toEqual([
          '--session-id',
          sessionId,
          '--append-system-prompt',
          sharedAgentInstructionsForPrompt(sharedAgentInstructions),
          '',
        ]);
      }
    }
  });

  it('uses OpenCode’s native file overlay and leaves inline config intact', async () => {
    const binDir = mkdtempSync(join(homedir(), 'opencode-bin-'));
    await writeFile(
      join(binDir, 'opencode'),
      `#!/bin/sh
      node -e '
        const fs = require("node:fs");
        const { OPENCODE_CONFIG, OPENCODE_CONFIG_CONTENT } = process.env;
        const config = JSON.parse(fs.readFileSync(OPENCODE_CONFIG, "utf8"));
        const [file] = config.instructions;
        process.stdout.write(JSON.stringify({ file, text: fs.readFileSync(file, "utf8"), inline: JSON.parse(OPENCODE_CONFIG_CONTENT) }));
      '
    `,
      { mode: 0o700 }
    );
    const options = {
      mode: 'opencode',
      sessionId,
      sharedAgentInstructions,
      openCodeConfig: {
        configContent: '{"instructions":["existing.md"]}',
      },
    };
    const command = renderRemoteCliCommand('opencode', options)!;
    const result = JSON.parse(
      execFileSync('sh', ['-c', command], {
        encoding: 'utf8',
        env: { PATH: `${binDir}:${process.env.PATH}` },
      })
    );
    expect(result.text).toBe(sharedAgentInstructionsForPrompt(sharedAgentInstructions));
    expect(result.inline.instructions).toEqual(['existing.md']);
    expect(existsSync(result.file)).toBe(false);
    expect(buildRemoteLaunchCommand({ ...options, mode: 'opencode', remote })).toContain('OPENCODE_CONFIG');
    expect(dockerCommand('opencode')).toContain('OPENCODE_CONFIG');
    expect(dockerCommand('opencode', { ...docker, commands: { opencode: 'exec custom-wrapper' } })).not.toContain(
      'OPENCODE_CONFIG'
    );
  });

  it('carries the setting through built-in SSH and Docker launches and leaves exact commands intact', () => {
    for (const mode of ['codex', 'claude'] as const) {
      const marker = mode === 'codex' ? 'developer_instructions=' : '--append-system-prompt';
      expect(buildRemoteLaunchCommand({ mode, sessionId, remote, sharedAgentInstructions })).toContain(marker);
      expect(dockerCommand(mode)).toContain(marker);
      expect(
        buildRemoteLaunchCommand({
          mode,
          sessionId,
          remote: { ...remote, commands: { [mode]: 'exec custom-wrapper' } },
          sharedAgentInstructions,
        })
      ).not.toContain(marker);
      expect(dockerCommand(mode, { ...docker, commands: { [mode]: 'exec custom-wrapper' } })).not.toContain(marker);
    }
    expect(
      buildSpawnCommand({
        mode: 'codex',
        sessionId,
        sharedAgentInstructions,
        codexConfig: { baseCommand: 'exec custom-wrapper' },
      })
    ).toBe('exec custom-wrapper');
  });
});
