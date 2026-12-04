import { readFile } from 'node:fs/promises';
import { dataPath } from './config/instance.js';
import { getCli } from './config/cli-registry/registry.js';

export const MAX_SHARED_AGENT_INSTRUCTIONS_LENGTH = 4000;

export function isValidSharedAgentInstructions(value: string): boolean {
  // Allow Markdown whitespace and Unicode, but reject controls and unpaired surrogates.
  // In particular a NUL cannot appear in a process argument.
  return !Array.from(value).some((character) => {
    const code = character.codePointAt(0)!;
    return (
      (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127 || (code >= 0xd800 && code <= 0xdfff)
    );
  });
}

/** Read at launch so a saved change takes effect without restarting Codeman. */
export async function readSharedAgentInstructions(mode: string): Promise<string | undefined> {
  if (!getCli(mode)?.capabilities.sharedInstructions) return undefined;
  try {
    const settings = JSON.parse(await readFile(dataPath('settings.json'), 'utf-8')) as Record<string, unknown>;
    const instructions = settings.sharedAgentInstructions;
    if (
      typeof instructions === 'string' &&
      instructions.length <= MAX_SHARED_AGENT_INSTRUCTIONS_LENGTH &&
      isValidSharedAgentInstructions(instructions) &&
      instructions.trim()
    ) {
      return instructions;
    }
  } catch {
    // A missing or unreadable settings file must not stop agent launches.
  }
  return undefined;
}

export function sharedAgentInstructionsForPrompt(instructions?: string): string | undefined {
  if (!instructions) return undefined;
  return (
    'Shared Codeman instructions. Apply these defaults alongside the native project instructions. ' +
    'When they conflict, follow the more specific project instructions.\n\n' +
    instructions
  );
}

/** Codex expects a TOML basic string on the right side of the --config argument. */
export function codexSharedInstructionsConfig(instructions?: string): string | undefined {
  const prompt = sharedAgentInstructionsForPrompt(instructions);
  return prompt === undefined ? undefined : `developer_instructions=${JSON.stringify(prompt)}`;
}

/** Native arguments for built-in launch paths that do not use the argv registry templates. */
export function sharedAgentInstructionsArgs(mode: string, instructions?: string): string[] {
  if (!instructions) return [];
  switch (getCli(mode)?.capabilities.sharedInstructions) {
    case 'append-system-prompt':
      return ['--append-system-prompt', sharedAgentInstructionsForPrompt(instructions)!];
    case 'developer-instructions':
      return ['--config', codexSharedInstructionsConfig(instructions)!];
    default:
      return [];
  }
}
