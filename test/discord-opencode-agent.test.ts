import { expect, it, vi } from 'vitest';
import { discordOpenCodeAgentControl } from '../src/discord-opencode-agent.js';

const composer = (agent: 'Build' | 'Plan', draft = '') =>
  [
    '  ┃',
    draft ? '  ┃  ' + draft : '  ┃',
    '  ┃',
    `  ┃  ${agent} · GPT`,
    '  ╹▀▀▀▀▀▀▀▀▀▀',
    '        tab agents  ctrl+p commands',
  ].join('\n');
const slash = '  ┃ /agents     Switch agent         ┃\n' + composer('Build', '/agents');
const picker = (filter?: string, selection?: string) =>
  [
    '     Select agent       esc',
    '',
    '     ' + (filter ?? 'Search'),
    '',
    '     ' + (selection ?? 'build native'),
    '',
  ].join('\n');

function leaseTest(screens: string[]) {
  const capture = vi.fn(async () => screens[0]);
  const write = vi.fn(async (_key: string, verifyFrame?: (frame: string) => boolean) => {
    if (verifyFrame && !verifyFrame(screens[0])) return false;
    screens.shift();
    return true;
  });
  const lease = { current: () => !!screens.length, capture, write, cancelMenu: vi.fn() };
  return { lease, write };
}

it('selects Plan through the native agent picker and reports the observed composer', async () => {
  const { lease, write } = leaseTest([
    composer('Build'),
    slash,
    picker(),
    picker('plan', 'plan native'),
    composer('Plan'),
  ]);
  expect(await discordOpenCodeAgentControl('agent plan', (operation) => operation(lease))).toEqual({
    text: 'OpenCode switched to **Plan**.',
  });
  expect(write.mock.calls.map(([key]) => key)).toEqual(['/agents', '\r', 'plan', '\r']);
  expect(write.mock.calls.filter(([key, verify]) => key === '\r' && verify)).toHaveLength(2);
});

it.each([
  composer('Build', 'Unsent text'),
  composer('Plan').replace('tab agents  ctrl+p commands', '■⬝■⬝■⬝■⬝  esc interrupt'),
  '┃  Allow once  Allow always  Reject\n┃  ⇆ select  enter confirm',
])('leaves unsent input, active turns, and permission dialogs untouched', async (screen) => {
  const { lease, write } = leaseTest([screen]);
  expect((await discordOpenCodeAgentControl('agent build', (operation) => operation(lease))).text).toContain('idle');
  expect(write).not.toHaveBeenCalled();
});

it('does not retry Enter when the native screen changed before dispatch', async () => {
  const { lease, write } = leaseTest([composer('Build'), slash]);
  write.mockImplementationOnce(async () => true);
  const capture = vi
    .fn()
    .mockResolvedValueOnce(composer('Build'))
    .mockResolvedValueOnce(slash)
    .mockResolvedValueOnce(slash);
  // "slash" was observed, but the queued Enter sees a different frame.
  write.mockImplementationOnce(async (_key, verify) => verify?.('Permission prompt') ?? false);
  expect(
    (await discordOpenCodeAgentControl('agent plan', (operation) => operation({ ...lease, capture }))).text
  ).toContain('did not confirm');
  expect(write.mock.calls.map(([key]) => key)).toEqual(['/agents', '\r']);
  const cleanup = lease.cancelMenu.mock.calls[0][0] as (frame: string) => string | undefined;
  expect(cleanup(slash)).toBe('\x15');
  expect(cleanup('┃  Allow once  Allow always  Reject')).toBeUndefined();
});
