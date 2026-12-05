import type { DiscordControlReply } from './discord-bridge.js';
import type { NativeModelSettingsLease } from './native-model-settings.js';
import { stripAnsi } from './utils/regex-patterns.js';

type Agent = 'build' | 'plan';

const slash = '/agents';
const label = (agent: Agent): string => (agent === 'build' ? 'Build' : 'Plan');

function rows(frame: string): string[] {
  return stripAnsi(frame)
    .split('\n')
    .map((row) => row.trimEnd());
}

function lastMatchingRow(screen: string[], pattern: RegExp): number {
  for (let row = screen.length - 1; row >= 0; row--) {
    if (pattern.test(screen[row])) return row;
  }
  return -1;
}

// Match the active framed composer immediately above its hint row. A busy
// footer, pasted text, overlay, or quoted mode in the transcript is insufficient.
function composer(frame: string, draft?: string): Agent | undefined {
  const screen = rows(frame);
  const bottom = lastMatchingRow(screen, /^ *╹▀{8,}/);
  if (bottom < 3 || !/ctrl\+p +commands\b/.test(screen[bottom + 1] ?? '')) return;
  const lines = screen
    .slice(bottom - 4, bottom)
    .map((row) => /^ *┃(?: {2}(.*))?$/.exec(row)?.[1] ?? (row.trim() === '┃' ? '' : null));
  if (lines.length !== 4 || lines.some((line) => line === null)) return;
  const agent = /^(Build|Plan) (?:· +)?\S/.exec(lines[3]!)?.[1].toLowerCase() as Agent | undefined;
  const typed = lines.slice(0, -1).filter(Boolean);
  if (
    draft === undefined
      ? typed.length > 1 || (typed.length === 1 && !/^Ask anything(?:…|\.\.\.) "/.test(typed[0]!))
      : typed.length !== 1 || typed[0] !== draft
  )
    return;
  return agent;
}

function stagedPickerCommand(frame: string): boolean {
  return !!composer(frame, slash) && rows(frame).some((row) => /^ *┃ \/agents +Switch agent(?: +┃)?$/.test(row));
}

function picker(frame: string, agent?: Agent): boolean {
  const screen = rows(frame);
  const at = lastMatchingRow(screen, /^ +Select agent {2,}esc$/);
  if (at < 0) return false;
  const first = screen[at + 2]?.trim();
  if (agent === undefined) return first === 'Search';
  // The filtered picker must show the exact native agent as the single result.
  const left = screen[at].indexOf('Select agent');
  const selection = screen[at + 4]?.slice(left).trim();
  const next = screen[at + 5]?.slice(left).trim();
  return first === agent && (selection === agent + ' native' || selection === '● ' + agent + ' native') && !next;
}

async function waitFor<T>(
  lease: NativeModelSettingsLease,
  read: (frame: string) => T | undefined
): Promise<T | undefined> {
  for (let attempt = 0; attempt < 10 && lease.current(); attempt++) {
    const found = read(await lease.capture());
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return undefined;
}

/** Drive the native picker without submitting a prompt or choosing from an unverified screen. */
export async function discordOpenCodeAgentControl(
  command: string,
  operate: (
    operation: (lease: NativeModelSettingsLease) => Promise<DiscordControlReply>
  ) => Promise<DiscordControlReply>
): Promise<DiscordControlReply> {
  const value = /^agent(?: +(build|plan))?$/i.exec(command);
  if (!value) return { text: 'Use !codeman agent [build|plan] in an OpenCode session thread.' };
  const requested = value[1]?.toLowerCase() as Agent | undefined;
  try {
    return await operate(async (lease) => {
      const agent = composer(await lease.capture());
      if (!agent)
        return {
          text: 'OpenCode needs an idle Build or Plan composer. Resolve any dialog or unfinished input in the terminal.',
        };
      if (!requested || requested === agent) return { text: `OpenCode agent: **${label(agent)}**.` };

      try {
        if (
          (await lease.write(slash)) &&
          (await waitFor(lease, stagedPickerCommand)) &&
          (await lease.write('\r', stagedPickerCommand)) &&
          (await waitFor(lease, (frame) => picker(frame))) &&
          (await lease.write(requested)) &&
          (await waitFor(lease, (frame) => picker(frame, requested))) &&
          (await lease.write('\r', (frame) => picker(frame, requested))) &&
          (await waitFor(lease, (frame) => composer(frame) === requested))
        ) {
          return { text: `OpenCode switched to **${label(requested)}**.` };
        }
      } finally {
        await lease.cancelMenu((frame) => {
          if (picker(frame) || picker(frame, requested)) return '\x1b';
          if (composer(frame, slash)) return '\x15';
          return undefined;
        });
      }
      return { text: 'OpenCode did not confirm the requested agent. Check the terminal for its current mode.' };
    });
  } catch {
    return {
      text: 'OpenCode could not verify an idle terminal for this change. Check its current mode in the terminal.',
    };
  }
}
