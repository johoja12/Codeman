import { describe, expect, it } from 'vitest';
import { getCli } from '../src/config/cli-registry/index.js';
import { compileVersionRegex } from '../src/config/cli-registry/patterns.js';
import { isBlockedScreen } from '../src/session-activity.js';

const detect = getCli('opencode')!.capabilities.workDetect!;
const pattern = compileVersionRegex(detect.blockedLine!);
const choices = '┃  Allow once   Allow always   Reject';
const hint = '┃  ⇆ select  enter confirm';
const confirmation = ['┃  △ Always allow', '┃', '┃  Allow this path for the session?', '┃  Confirm   Cancel', hint];

function blocked(rows: string[]): boolean {
  return isBlockedScreen(rows.join('\n'), pattern, detect.blockedLines);
}

describe('OpenCode permissions on the terminal screen', () => {
  it('uses a valid registry pattern and omits terminal context from Discord', () => {
    expect(pattern).not.toBeNull();
    expect(detect.blockedDiscordContext).toBe(false);
  });

  it.each([
    [choices, hint],
    [choices, '┃  ctrl+f fullscreen   ⇆ select  enter confirm'],
    [choices, '┃', hint, '┃'],
    confirmation,
  ])('detects the active permission choices or confirmation (%s)', (...rows) => {
    expect(blocked(rows)).toBe(true);
  });

  it('ignores unrelated confirmations and dialog text above the composer', () => {
    expect(blocked(['┃  Confirm   Cancel', hint])).toBe(false);
    expect(blocked([choices, hint, '┃  Ask anything', '┃  Build  model'])).toBe(false);
    expect(blocked(['┃  Ask anything', '┃  Build  model'])).toBe(false);
  });
});
