import { describe, expect, it } from 'vitest';
import { parseOpenCodeHistory } from '../src/discord-opencode-history.js';
import { hashDiscordPrompt } from '../src/discord-native-execution.js';

const id = 'ses_example';
const timestamp = '2026-12-05T00:00:00Z';
const binding = { id, fingerprint: 'a'.repeat(64), inode: '1:2', offset: 10, run: '00000001' };
const cursor = (row: number) => `${id}:${row}:0123456789abcdef`;
const user = { id: 'msg_user', role: 'user', cursor: cursor(1), timestamp, text: 'Check the output' };
const update = {
  id: 'msg_update',
  role: 'assistant',
  cursor: cursor(2),
  timestamp,
  text: 'Reading **logs**',
  phase: 'commentary',
  parent: user.id,
  finish: 'running',
};
const answer = {
  id: 'msg_answer',
  role: 'assistant',
  cursor: cursor(3),
  timestamp,
  text: '| Key | Value |\n|---|---|\n| Result | OK |',
  phase: 'final_answer',
  parent: user.id,
  finish: 'stop',
};
function parse(rows: object[], priorUser?: object, after?: string) {
  return parseOpenCodeHistory(JSON.stringify({ binding, rows, priorUser, partial: false, hasMore: false }), after)
    .history;
}
describe('OpenCode Discord history', () => {
  it('keeps the original Markdown and records completion for the native parent', () => {
    const result = parse([user, update, answer]);
    expect(result.turns.map((t) => t.text)).toEqual([user.text, update.text, answer.text]);
    expect(result.turns[1].phase).toBe('commentary');
    expect(result.executions).toEqual([
      {
        userCursor: user.cursor,
        cursor: answer.cursor,
        timestamp,
        state: 'completed',
        promptHash: hashDiscordPrompt(user.text),
      },
    ]);
  });
  it('uses a prior prompt for completion proof without republishing it', () => {
    const result = parse([answer], user, update.cursor);
    expect(result.verifiedAfter).toBe(update.cursor);
    expect(result.scannedCursor).toBe(answer.cursor);
    expect(result.turns.map((t) => t.cursor)).toEqual([answer.cursor]);
    expect(result.executions?.[0]).toMatchObject({ state: 'completed', userCursor: user.cursor });
  });
  it('never treats tool steps or unlinked terminal messages as completed', () => {
    expect(parse([user, update]).executions?.[0].state).toBe('running');
    expect(parse([user, { ...answer, parent: 'msg_other' }]).executions?.[0].state).toBe('submitted');
    expect(parse([user, { ...answer, finish: 'error', text: '' }]).executions?.[0].state).toBe('execution_error');
    expect(() => parse([{ ...answer, cursor: 'ses_other:3:0123456789abcdef' }])).toThrow();
  });
});
