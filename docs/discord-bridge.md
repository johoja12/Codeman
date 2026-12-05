# Discord bridge

Codeman can post to a private Discord server when a session needs you, group sessions into case channels and session threads, and paste your reply into that session. It only makes outbound connections, so Codeman is not exposed to the internet and it works when you are away from your network.

> [!WARNING]
> A reply from an allowed Discord account is typed into agents that can run shell commands. Treat that Discord account like a login to the machine: turn on 2FA and use a strong, unique password.

## What it does

- Session thread titles show **⚫ Idle**, **🟡 Working**, **🔴 Needs input**, or **⚫ Offline**. Foreground execution, background tasks and waiting/checking agents all count as Working, so transitions between work types do not rename the thread. Typing is scoped to the session’s own thread and continues only during foreground execution; background-only terminals and waiting/checking agents do not renew it. Input-needed and exit take precedence; Idle settles after 30 seconds. Discord creates system notices for renames and does not offer silent thread renames. Cosmetic updates never create or reopen threads, send messages or interrupt execution.
- Claude Code's native next-prompt suggestion appears on the session card when its styled terminal composer is empty and the session is ready. **Use suggestion** opens an editable prompt; only submitting that form sends it. Typed drafts, busy/background sessions and stale suggestions are excluded. This uses Claude's own suggestion, without an extra model call.
- Posts when a session asks for permission, asks a question, goes idle or errors. Which of these a CLI can raise depends on the hooks it has: Claude Code sends a turn end (`stop`, an `info` event that posts only when **Which events** is set to Everything, and `idle_prompt`, which posts by default after the turn has waited a minute). DeepSeek Harness sends only `stop`. Codex, OMP, OpenCode, Gemini, Antigravity, Pi, Grok and Copilot send no turn end, so they reach Discord through an error, a blocked respawn, a stopped crash loop or their own `codeman notify`; Codex's permission and question dialogs are also read off its screen.
- Posts a finished turn, and an error or blocked alert, as the CLI's whole last message, with its bold, lists and numbered questions kept (a Markdown table becomes stacked labeled records that wrap naturally on mobile), split over several posts if it is long. It reads the CLI's transcript where it keeps one (Claude Code, Codex, DeepSeek Harness, OMP) and otherwise splits the screen into turns (OpenCode, Gemini, Antigravity, Pi, Grok, Copilot), which can start mid-message when a long answer has scrolled off. A shell, and a permission or question dialog, show the last lines of the screen instead, without the prompt row and status lines under them.
- Notifications mode creates one thread per tab in a parent channel. Full interface mode creates one channel per case in your configured category, with one thread per session. For example, `#saif` contains `w1-saif` and `w2-saif`. Replies reach that exact session.
- In Full mode, Claude single-choice and checkbox questions are also detected from the current visible pane when remote question hooks are missing. The question and all choice labels are forwarded once, with retries if delivery fails. Single-choice Claude questions offer answer buttons in a Discord card and in Codeman’s Approvals Inbox (App Settings → Panels). Selecting an answer rechecks the exact live question and cursor before submitting once. Checkbox questions and custom text still use the terminal. Ordinary chat messages cannot accidentally answer a pending question. If delivery is unconfirmed, inspect the terminal; the selection is never replayed automatically. A failed pane read does not clear a pending question.
- Claude’s “We recommend compacting earlier” settings menu is also forwarded in Full mode, including the current compaction threshold and choices. Its arrow-key size slider stays terminal-only; Discord does not select a threshold or translate digits into settings changes. Partial captures do not clear the alert, and a fresh normal composer clears it after the menu closes.
- Pastes your reply into that session as one prompt, preserving Markdown, indentation and line breaks, then sends Enter separately. For supported single-choice dialogs, a single digit sent while a permission or question is waiting goes as the key alone, without Enter, because the dialog acts on the keypress.
- Lets a CLI post a deliberate message (for example "press the reset button on the case") with the `codeman notify` command, which calls `POST /api/sessions/:id/discord-notify`. Each tab may post 6 a minute; past that the command says "too many messages", so a looping agent cannot ping your phone without end.
- Saves files you attach in a thread into that tab's working folder and tells the CLI the path. A CLI can send a file back with `codeman notify "message" --file <path>`.
- Tells each CLI about `codeman notify` (see [Telling the CLIs](#telling-the-clis)).

Streamed commentary, progress status, mirrored prompts, tool output and supplemental chunks/files are silent: they remain visible and may show an unread badge, but do not trigger push or desktop notifications. The first final-response card remains eligible for normal notifications; permission and needs-input alerts retain their existing notification and mention policy. Discord server/thread mute settings and per-user notification preferences still apply.

Completed native Codex PNG-generation events are delivered as silent inline image galleries even when the final reply has no Markdown file link. The reader verifies the exact native event cursor and current conversation/profile, and opens only that event’s PNG under its conversation’s `generated_images` directory. Symlinks, non-PNG data, changed events/profiles and files over 8 MB are refused. Opaque result/base64 and revised prompts are not forwarded. General file-serving roots remain workspace-confined; container and multi-user image export are unavailable. Historical events already passed by the live checkpoint are not automatically replayed.

## Setup

Do these once, in order. Never paste the bot token into a chat or a session.

### 1. Create a private server

1. In Discord choose **Add a Server**, **Create My Own**, **For me and my friends**.
2. Invite nobody and create no invite links.
3. Create one text channel, for example `#codeman-cli`.

### 2. Copy the IDs

1. Open **User Settings**, **Advanced** and turn on **Developer Mode**.
2. Right-click the server, the channel and your own avatar, and choose **Copy ID** for each. You need the guild ID, the parent channel ID and your user ID.

### 3. Create the application

1. Go to <https://discord.com/developers/applications> and choose **New Application**.
2. Name it `Codeman`.

### 4. Configure the bot

On the **Bot** tab:

1. Choose **Reset Token** and copy it. It is shown once.
2. Turn **Public Bot** off, so nobody else can add it. Discord refuses this while the app has a default install link, so first open the **Installation** tab, set **Install Link** to **None** (untick Guild Install and User Install if it will not save) and save, then come back here.
3. Leave **Requires OAuth2 Code Grant** off.
4. Under **Privileged Gateway Intents** turn **Message Content Intent** on. Leave **Server Members Intent** and **Presence Intent** off.

### 5. Invite the bot with minimal permissions

On **OAuth2**, **URL Generator**:

1. Tick the scope `bot` only. Do not tick `applications.commands` or anything else.
2. Tick only these permissions (Attach Files and Embed Links are optional: without them, files cannot be sent from a CLI and links show no preview):

   | Permission               | Why                                  |
   | ------------------------ | ------------------------------------ |
   | View Channels            | See the parent channel               |
   | Send Messages            | Post in the parent channel           |
   | Send Messages in Threads | Post in each tab's thread            |
   | Create Public Threads    | Make a thread per tab                |
   | Read Message History     | Read your replies                    |
   | Add Reactions            | Acknowledge a reply that was typed   |
   | Attach Files             | Send a file from a CLI to the thread |
   | Embed Links              | Show previews for links in posts     |

3. Open the generated URL, choose your private server and authorise.
4. Check the **Installation** tab still shows **Install Link: None**, so there is no public way to add the bot.

The ticked boxes are the source of truth. As a cross-check, these eight permissions add up to the permissions integer `309237763136`.

### 6. Optional: allow deleting threads

Only needed for `onSessionDelete: delete`. Give the bot role **Manage Threads** on the parent channel only, as a channel permission override and not server-wide. Skip this if you are happy to keep or archive threads.

### 7. Never grant

Administrator, server-wide Manage Roles, Manage Messages, Mention Everyone, or voice permissions. Full interface mode additionally needs Manage Channels, Create Public Threads, Send Messages in Threads and Manage Threads on the private case category.

### 8. Configure Codeman

1. Open **Settings**, **Notifications**, then the **Discord** group.
2. Enter the bot token, guild ID, parent channel ID and your user ID in the allowlist.
3. Choose the options below and press **Send test**. A test message should appear in the channel.

The token is stored in `~/.codeman/discord.json` with mode 0600. It is never returned by the API, written to logs or sent over SSE.

### 9. Phone alerts

In the Discord mobile app set the server to **All Messages**. Discord's own push notification is what reaches you off-network.

## Options

### Notifications or Full interface

Settings → Notifications → Discord has a **Discord mode** selector, independent of the enable switch:

The modal’s main **Save** and **Apply** buttons save edited Discord settings too. The group’s own **Save** remains available. Full mode automatically creates a private **Codeman** category when **Case category ID** is blank; you can enter an existing category ID instead. A rejected save keeps Settings open and brings the error into view. The bot needs **Manage Channels** and **Manage Threads**, as well as the message/thread permissions listed below.

- **Notifications** (`mode: "notifications"`, the default) preserves the existing alerts and thread replies. Threads are created on the first alert, or for new tabs when **Create threads** is set to **For every new tab**.
- **Full interface (preview)** (`mode: "full"`) creates a case channel and one thread per session for every existing session when enabled, after restart/restoration, and for each new session immediately, inside the configured case category. This overrides lazy thread creation without changing the saved Notifications preference. It does not submit a prompt or start an agent.

Full interface mode includes channel synchronization, bounded native history/backfill, live responses, local/SSH files and the supported controls below. Provider-specific limitations remain; it does not mirror a terminal screen.

Use **Sync sessions** to check discovery, retry failed cleanup and provision missing session destinations. The Settings API returns `sessionSync` with `state`, `total`, `ready` and `failed`; `POST /api/discord/sync` joins or starts a discovery pass (admin only in multi-user mode). Saves schedule discovery in the background so a slow Discord connection does not block Settings. Successful mappings are reused after retry and restart.

Changing back to Notifications preserves existing threads and their history. Disable the bridge with its enable switch. Only explicit session deletion uses the existing deletion policy; a dead agent or disconnected SSH host is not deletion. Full mode seeds each destination with at most six recent user-visible turns, clearly labeled Historical context. It persists exact native cursor boundaries before posting and confirmed per-turn progress afterward, so retry/restart does not duplicate catch-up. Use history/transcript commands for older or complete bounded context. Unavailable history leaves the session thread usable and can be retried by synchronization. No historical posts ping users.

| Option            | Values                      | Default         | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | --------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`            | `notifications`, `full`     | `notifications` | Legacy notification behavior or proactive session discovery in the full-interface preview.                                                                                                                                                                                                                                                                                                                                                        |
| `threadCreation`  | `lazy`, `onSessionStart`    | `lazy`          | `lazy` makes a thread on the first notification. `onSessionStart` makes one per new tab                                                                                                                                                                                                                                                                                                                                                           |
| `onSessionDelete` | `keep`, `archive`, `delete` | `archive`       | What happens to the thread when its tab is deleted. `delete` needs Manage Threads                                                                                                                                                                                                                                                                                                                                                                 |
| `staleThreads`    | `keep`, `archive`, `delete` | `keep`          | What happens to threads this bot made that no tab uses any more, checked after startup and then daily. A deleted tab's thread leaves the map, so this also archives or deletes threads that `onSessionDelete` kept or archived. Skips threads under an hour old, other people's threads and other channels, does nothing while the thread map is empty, and closes at most 25 per run. `delete` needs Manage Threads. Use one channel per Codeman |
| `pingMode`        | `off`, `critical`, `all`    | `critical`      | `critical` pings you for permission prompts, questions, errors and urgent posts                                                                                                                                                                                                                                                                                                                                                                   |
| `scope`           | `attention`, `all`          | `attention`     | `attention` skips the quiet "response complete" event. `all` sends it too                                                                                                                                                                                                                                                                                                                                                                         |
| `startupHint`     | on, off                     | on              | Tell Claude about `codeman notify` in its system prompt at launch                                                                                                                                                                                                                                                                                                                                                                                 |

### Case channels and session threads (Full mode)

Leave **Case category ID** blank and save enabled Full mode to create a private **Codeman** category automatically. It denies View Channel to @everyone and grants access to the bot and your configured allowed users; Discord administrators retain their usual access. Or create a **private category** yourself and copy its ID into this optional field. Grant the bot **Manage Channels**, **Create Public Threads**, **Send Messages in Threads** and **Manage Threads**, plus the message permissions above, scoped to that category. New case channels copy its permission overwrites. A public thread inside a private case channel inherits that channel's visibility; it is not public to the server.

```text
Codeman (private category)
  #saif
    w1-saif   → its existing Codex session
    w2-saif   → its existing Claude session
  #home
    w1-home   → its existing SSH session
```

Saved cases receive a case channel even when they have no sessions. Full-mode startup, settings sync and **Sync sessions** reconcile these empty channels; creating, linking or renaming a case also triggers channel sync. No agent, starter message or session thread is created for an empty case. Unreachable saved remote cases remain visible. Existing case channels are reused when a session starts.

Grouping uses configured case roots, initial workspaces, transport/host and owner metadata. Tab names such as `w1-saif` do not determine membership. Same-name cases on different hosts or roots stay separate. An unlinked shell groups only with sessions in its exact workspace on the same host and owner. This does not restart agents, change cwd, reset shell variables or copy environments. Each thread still targets one exact native session.

Send prompts, replies, files and task/history commands **inside the session thread**. A plain message in the case channel returns session-thread links and submits nothing, including when only one session exists. Management commands work there and in the configured Parent / control channel; `!codeman open <session-id>` finds an exact session. There is no implicit default session.

**When a session is deleted** keeps, archives (default), or deletes only that session's thread. The shared case channel and siblings remain. Empty case channels stay while their saved case exists. Explicitly deleting or unlinking a case queues removal of its owned Discord parent and history after its session tabs are closed. Remaining aliases of the same workspace protect the parent. Cleanup is retried from durable deletion intents; an absent/unreachable discovery row alone never authorizes deletion. A crash, disconnected host or recoverable missing session is not deletion. Unlocked auto-archived active threads reopen on use; a manually locked thread requires an explicit Discord unlock. Cleanup failures remain pending for retry.

Case channels and thread IDs are saved privately in instance-scoped `discord-case-channels.json` and `discord-case-threads.json`. Parent channels require the exact recorded guild, category and per-intent topic marker. Session threads require the exact starter-message ID, parent and bot owner. Creation is durably recorded before HTTP; a thread created from a message has that message's ID, allowing reconciliation after a lost response without adopting a similarly named thread. Uncertain starter posts use a stable nonce; aged uncertainty is reconciled from up to 100 recent messages, otherwise provisioning pauses for manual review. Do not delete ownership files to retry.

**Migrating from the earlier per-session-channel preview:** save Full mode and use **Sync sessions**. New case channels/threads are created and bounded historical context is loaded there. Old `discord-channels.json` resources and legacy notification threads/history are preserved, but old destinations do not accept input in Full mode. No Discord messages are moved or deleted. Automatic category ownership is stored privately in `discord-case-categories.json`. Interrupted creation is reconciled from a unique temporary setup name and exact permission overwrites; similarly named unowned categories are never adopted. A permissions refusal leaves the previous configuration intact and can be retried after the bot role is updated.

The old `onChannelDelete` setting is retained for configuration compatibility. Explicit case deletion cleanup is independent of the per-session thread policy. Switching back to Notifications resumes its original maps/preferences. The Notifications stale-thread sweep never runs in Full mode.

## Change an existing session's model or effort

In Full mode, send these commands inside that session's thread:

| Command                     | Result                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| `!codeman model`            | Inspect the native model and available choices, with selection buttons where canonical IDs are known. |
| `!codeman model gpt-6-luna` | Select a Codex model by ID for this session.                                                          |
| `!codeman model sonnet`     | Select an alias offered by the current Claude picker for this session.                                |
| `!codeman effort`           | Inspect the current effort and the model's available levels.                                          |
| `!codeman effort high`      | Apply and verify the effort for this session.                                                         |

These controls work with an idle Claude or Codex session, including SSH sessions, while keeping the existing conversation and thread. An unfinished composer draft, a pending dialog, a stopped agent or a session which is working is refused. Incoming Codeman keyboard input is held during a native settings transaction and replayed in order afterward; if new input arrives before a setting is applied, the operation cancels and dismisses its own picker. Buttons expire and bind to the session/input revision. Unsupported CLIs, Docker sessions, unknown menu layouts and unverifiable results require the web terminal. In multi-user mode these controls remain disabled until Discord identities can be mapped to Codeman users.

The bridge verifies the CLI's resulting setting before reporting success. It neither restarts the agent nor edits configuration files. Codex uses its session-only inline `/model` commands and rereads `/status`, including the conversation ID. Claude uses its verified native model picker and the **s — use this session only** action for both model and effort, then rereads that picker. It never sends Claude's inline `/model <alias>` or `/effort <level>` commands: those save defaults for future sessions in current Claude builds. Older builds without the explicit session-only picker action are refused. If a change cannot be confirmed, inspect the terminal before retrying; it is not automatically replayed.

Model availability and effort levels come from the running CLI's picker and public catalog metadata. If a Codex catalog cannot supply canonical IDs or supported efforts, the bridge still shows the native model labels and refuses to invent IDs or reasoning choices. CLI-reported selection does not override provider access or organization restrictions.

## Telling the CLIs

A CLI only posts deliberately if it knows it can. While the bridge is on:

- **Claude** (`startupHint`, on by default) is launched with `--append-system-prompt`, so nothing shows in the conversation. This reaches local tabs only: remote (ssh) and Docker launches are built outside the CLI registry, and have no `codeman` command anyway.
- **Every other CLI** is sent nothing: there is no silent way to tell it, and typing the note as a message would cost a model turn per tab. It can still run `codeman notify` if you tell it to.

The text explains `codeman notify "message" --urgent`. `codeman` is on the PATH of every session from the installer or an npm install (a git checkout run without the installer has no `codeman` command) and reads `CODEMAN_SESSION_ID` and `CODEMAN_API_URL`, so no other setup is needed. Without a bridge it prints that the bridge is off and exits cleanly. Tabs started before the bridge was enabled are not told; use the skill or `CLAUDE.md` for those.

## Files

- **Received:** files you attach to a reply from an allowed user are saved as `<working folder>/.codeman-discord/<message id>-<name>` (mode 0600) and the formatted reply the CLI sees ends with `[attached: <paths>]`. At most 5 files of 8 MB each; names are reduced to letters, digits, `.`, `_` and `-`; only Discord's own HTTPS addresses are fetched. Anything skipped is named in the thread. The folder ignores itself (it holds a `.gitignore` of `*`), so nothing in it is committed. SSH sessions receive verified uploads in the remote workspace, using the existing host key, user, port and SSH options. Python 3 is required on the remote host. Uploads use a private directory and file permissions; failures prevent prompt submission.
- **Sent:** `codeman notify "message" --file <path>` uploads a regular file of at most 8 MB. The real path (symlinks followed) must be inside the tab's working folder, and a file on the attachment blocklist (`.env`, keys under `.ssh`, Codeman's own state) is refused even there, which stops an upload of something sensitive by mistake. The agent runs as your user, so this is a guard against accidents, not a sandbox. For local or SSH sessions, send `!codeman file /absolute/path` in the mapped destination. The bridge reads a bounded regular file inside that workspace, or offers a one-file review for an external output; sensitive paths remain blocked. Transfers show progress reactions and never execute a model turn.
- **Outputs outside the session folder:** an explicit generated-file link offers **Review <filename>**. The private review shows the host and full canonical path. **Allow this file** permits one download and attaches it to the original response, retaining its other files. It grants no folder access. Credential blocks and the four-file / 8 MB response limits still apply. Controls expire after six minutes and are cleared on restart; use `!codeman file /absolute/path` to request a fresh review for an older output. An uncertain upload is not automatically resubmitted as a new approval.
- A downloaded file is untrusted content: only allowed users can send one, but a CLI that opens it is exposed to anything written inside it.

## Security model

### Delivery and retries

Formatted replies preserve logical line breaks, tabs and leading/trailing blank lines in one bracketed paste, followed by one Enter. An internal whitespace-preservation option uses tmux's raw-newline paste mode instead of changing ordinary keyboard input. A direct PTY without the bracketed-paste transport refuses structured multiline input instead of submitting separate lines. Terminal control sequences are removed; Markdown remains literal text for the agent.

Response chunks retain code-block language hints, close/reopen code fences and avoid splitting Unicode surrogate pairs. An outbound payload fingerprint prevents automatic multipart retries from skipping changed content after a formatter upgrade. If an existing pending response has different or legacy formatting metadata, review it before resending; the bridge refuses to guess.

Inbound message IDs are durably claimed before any terminal write, including file-only replies. Duplicate gateway events reuse that claim across restart and never type the same message again. An interrupted transfer or attachment refusal prevents the prompt from being typed. A reply rejected by the one-second rate limit is explicitly reported; send a new message to retry it.

The ✅ reaction means **terminal transport accepted the input**, not that the agent started or completed the task. A false/throwing terminal write, or a restart during submission, is **uncertain**. Check the native session before sending anything again. The bridge never retries the entire prompt after an ambiguous write and never silently replays pending input on startup. Correlation with native running/completed turns will be added with live conversation observation.

Outbound posts use a stable Discord nonce for bounded retries (at most three requests) after a network error or server failure. Rate-limit delays are honored; waits over 30 seconds are surfaced instead of retried early. Notification-thread creation is not retried after an ambiguous network/server failure. Full-mode session threads use the durable starter-message reconciliation described above. Multi-part responses are serialized per session, record completed parts, and report failure if any part fails. A later retry can skip delivered parts; an uncertain post is not blindly replayed after restart.

Delivery metadata lives in instance-scoped `discord-delivery.json`, mode 0600, written atomically with file sync. It contains IDs, timestamps and delivery states, **not prompt text, message bodies, file bytes or bot tokens**. Retention is seven days with a 2,048-record cap; only the latest 256 completed outbound records are retained. Saturation or corrupt/unreadable tracking pauses new input rather than losing deduplication. Do not delete this file to retry a task: doing so discards the protection against replay.

Admins can inspect the latest 50 records through `GET /api/discord/deliveries`. States distinguish received input, transferred files, submission in progress, transport acceptance, delivered Discord posts, failure and uncertainty. This metadata is not a durable message-body outbox: uncertain output after a long outage requires review rather than a guaranteed automatic resend. Discord's nonce deduplication only covers recent messages.

- Only messages from IDs in `allowedUserIds`, in the configured guild, inside a thread Codeman created, are acted on. Everything else is dropped.
- Replies retain line breaks and indentation; terminal escape/control sequences are removed. Replies over 20,000 characters are refused explicitly instead of being silently truncated.
- Replies are rate limited per session.
- A Discord outage or a bad token never affects sessions. The bridge backs off, and the last error shows in Settings.

## Rotating and revoking

- **Rotate:** in the Developer Portal choose **Bot**, **Reset Token**, paste the new token into Codeman and press **Send test**.
- **Revoke:** kick the bot from the server or delete the application, then choose **Remove token** in Settings. Deleting `~/.codeman/discord.json` alone does not reach a running bridge, which keeps the token it loaded until Codeman restarts.
- If the token is ever pasted somewhere it should not be, reset it straight away.

## Troubleshooting

| Symptom                             | Check                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------ |
| Test fails with 401                 | The token is wrong or was reset. Paste the current one                   |
| Test fails with 403 or 50001        | The bot cannot see the parent channel. Check the role and the channel ID |
| Posts arrive but replies do nothing | Message Content Intent is off, or your user ID is not in the allowlist   |
| Thread is not deleted               | The bot lacks Manage Threads on the parent channel                       |
| Nothing arrives on the phone        | Check the Discord app's notification setting for the server              |

## Read-only conversation commands (Full mode)

Send `!codeman status` for the exact mapped session status. `!codeman history` shows recent role-separated, timestamped turns, with a cursor command to load older turns. `!codeman transcript` downloads the bounded user-visible transcript. These commands never type a prompt or consume a model turn.

Claude and Codex readers use an exact native UUID, including SSH sessions. Python 3 must be installed on the host containing the transcript. Custom CLAUDE_CONFIG_DIR/CODEX_HOME overrides are honored. Missing or ambiguous identity/transcripts, unsupported CLIs and containers report history unavailable, without guessing from a shared working directory or terminal redraws. At most the last 2 MB of complete JSONL rows are read; truncated history is explicitly labeled. Only user/assistant text is exported: reasoning, tool calls/results, synthetic/system context and sidechains are excluded. Cursors are bound to conversation and row identity; after conversation replacement, request history again.

## Live native responses (Full mode)

Full mode follows new Claude, Codex and OpenCode assistant text after the durable historical boundary. It never interprets terminal redraws as fresh answers. Tables become labeled records rather than padded monospace grids, so long status text wraps naturally. Inline formatting/links and all fields are retained; literal code-fenced tables remain unchanged. Oversized or excessively expanding tables are left as written to keep processing bounded. Updates are bounded and split for Discord; oversized responses include a text attachment. Native assistant responses use Components V2: one colored card containing its heading, Markdown body, pagination and response controls. User prompts use the same unified card layout. Code blocks are preserved and explicit attached files stay inside that card when component limits permit. Body chunks remain below 1,900 characters and link previews are suppressed. Green “Turn finished” requires native completion for the exact preceding user turn; an answer without that proof has a neutral blue “Response received” header. This confirms turn completion, not the truth of build/test/deployment claims in its prose. Session control cards remain separate. Conversation mode shows explicit Codex commentary and Claude assistant text before tool use as chronological gray Update cards, grouping adjacent updates from each polling batch. Final answers retain their own response card; unclassified assistant text remains an ordinary answer. “Show updates” opens full-text, paginated progress for the original task in a private panel. Previous/Next browse loaded text, Load more continues bounded native-history reads, Refresh rereads that task, and Download updates exports the complete loaded task once its end is reached. Reads stop at the next user prompt. Exports are limited to 8 MB; larger tasks require the web transcript. Response references retain only cursor metadata (up to 1,024 references for 30 days) so read-only buttons can recover after restart even outside the recent-history window. Response buttons reuse guarded results/files, download the exact response and link to the web session. Menus can expire; reopen session controls or History if needed. Native assistant messages use their Markdown directly, without role/ISO timestamp headings or repeated host/session labels. Reserved internal memory-citation annotations are omitted from assistant display text before splitting, clipping or exporting; literal fenced code examples and ordinary citations remain intact. Metadata-only turns advance the native cursor without producing empty chat posts. A single durable status message is edited in place (Working, Needs your answer, Done, Interrupted or Task failed); Done requires native completion evidence. Automatic idle/stop alerts do not repeat text already delivered by the exact native stream. Real questions, approvals, errors, deliberate notifications and attachments are preserved. When native history is unavailable or streaming is off, ordinary notification fallback remains available. Historical catch-up keeps role/provenance labels but omits redundant ISO timestamps; explicit history/transcript commands retain their timestamps. `!codeman stream conversation` is the default, `!codeman stream quiet` shows final responses only, and `!codeman stream tools` additionally includes bounded **tool result text** (not tool arguments or reasoning). Legacy `responses` and `verbose` remain aliases for Quiet and Tools, and `!codeman stream off` pauses output for this destination. History/transcript commands remain available.

Polling is bounded and round-robin (up to eight sessions per pass), with longer intervals for idle/SSH sessions. It is response-event streaming, not keystroke/token-level terminal mirroring. Unsupported/missing native histories pause output with actionable feedback; the bridge does not replay scrollback. Mode changes, tab switches and process restart preserve native boundaries.

Delivery records can move from input accepted to running/completed/interrupted/execution error only after matching the exact conversation, a new native user-message cursor and the submitted prompt fingerprint. Codex completion needs a native turn ID; Claude completion needs linked message ancestry and an end-turn marker. Unverifiable execution stays unconfirmed. A queued prompt cannot steal a previous task's completion. No task is resubmitted to recover a response. After an ambiguous long outage, use history/transcript to retrieve the answer explicitly rather than blindly resending the task.

## Questions, permissions and interruption (Full mode)

Question/permission alerts offer buttons when the existing web-UI answer adapter can verify the native dialog. Use `!codeman pending` to refresh the choices, or use the exact `!codeman answer ...` fallback shown below the prompt. Choices retain their original CLI labels; the bridge never turns an allow-once action into an allow-always action. A question/permission dialog blocks ordinary prompt replies in Full mode, preventing a stale digit from becoming unrelated terminal input.

Controls bind the exact session, channel, message, prompt ID, revision and allowed Discord user. Duplicate clicks, changed questions, expired controls and web/terminal resolutions are rejected; resolved controls are removed on the next refresh. Buttons expire after ten minutes and after a server restart; request pending again. Gateway components require no slash-command registration, public interaction URL or new bot intents. Use a bot with Interactions Endpoint URL unset so Discord delivers interactions over the Gateway ([Discord interaction delivery](https://github.com/discord/discord-api-docs/blob/main/developers/interactions/overview.mdx)). Message Content intent remains required.

`!codeman interrupt` offers a confirmation for the current task. It sends Ctrl+C through the existing session input path and leaves the session open. A changed/finished task invalidates the confirmation; interruption is requested, not assumed complete. No destructive session deletion control is exposed.

Claude's verified dialogs work through the shared approval service for local/SSH sessions. Codex and other screen-only dialogs flagged by Codeman as terminal-only remain terminal-only: it cannot safely infer their approval keystrokes. Free-text/multipart prompts that the native adapter cannot verify must be completed in the terminal. Discord shows that limitation rather than pretending approval succeeded.

### Remote Claude profile recovery

For restored Claude panes, the bridge reads the sole interactive Claude process attached to the configured remote tmux pane. Its own `HOME`/`CLAUDE_CONFIG_DIR` selects the transcript profile. A validated `--resume`/`--session-id` can replace an unbound tab-ID placeholder only after the transcript read and a second matching process probe. Existing conversation pins are preserved; first-hand SessionStart identity wins over stale startup arguments after `/clear`. Multiple agents, unsupported invocations, changed processes and conflicting profiles remain unverified. This lookup sends no terminal input and changes no account settings.

### Removed-session thread cleanup

Full-mode startup, manual synchronization and a periodic sweep reconcile tracked session threads against the complete restored session inventory, including persisted and pending reboot-recovery sessions. Missing sessions follow `onSessionDelete` (archive by default). The bridge validates its persisted ownership and rechecks the inventory before changing a thread. Failed cleanup retries on a later sweep. Saved case channels remain even when they have no session threads; unsupported restore state and unrelated/manual Discord threads are left alone.

### Codex model information

Pinned session cards and Settings can show the last model and effort reported by native Codex `turn_context` metadata. These values are scoped to the exact conversation and CLI format, labelled **last reported**, and do not override current native observations. Local managed Codex panes use the attached process's verified profile directory, including custom-command `CODEX_HOME`, rather than assuming the web service's default. The process is rechecked after reading; ambiguous or changed profiles fail closed. No model command or task input is sent to obtain this metadata.

### Automatic identity and thread membership reconciliation

The bridge retries missing native Codex conversation identities automatically. A dedicated input lease permits only the CLI-local `/status` read, including during an active task, after verifying an empty composer. It never submits a task, changes a model, clears a draft, interrupts work or starts a replacement agent. An already visible status is read without another command. The exact transcript and a second native capture must confirm the same conversation before its ID is persisted. Drafts, revoked access, changed profiles and permission dialogs defer recovery; background checks retry later.

In Full mode, configured allowed users are added to verified live session threads after creation and during reconciliation, including existing threads after restart. Requests use idempotent thread-member PUTs, bounded caching and retry backoff. Archived, locked, foreign and removed-session destinations are skipped; membership failures do not recreate threads, remove members, or replay input. Notification-only behavior is unchanged.

## Live status and recovery controls

Discord distinguishes **Agent exited — recovery needed**, **Connection lost**, and **Connection unverified** from Idle. A dead local SSH client does not prove the remote agent has exited. Read-only checks verify the remote pane and supported native conversation/profile; slow or failed probes keep an unverified state. Background checks never launch a CLI or replay a task, and remote transport failures remain separate from the local clean-exit sweep.

Unavailable session cards offer **Reconnect** for a living remote agent behind a dead proxy, or **Resume conversation** when an absent owned remote agent has a supported built-in launcher and an exact saved conversation. Opaque launchers, ambiguous identities and unsupported exact resume paths require web/manual recovery. **Start new session** uses the existing case-bound confirmation; **Refresh status** rechecks without typing; **Open in Codeman** appears when a reachable web URL is available. Scope, actor, conversation and live state are rechecked before recovery. A currently living agent is never restarted by a stale Resume button.

**Resume & resend** (or **Reconnect & resend**) is only offered for a durable refusal made before terminal input. The original Discord text-only message is revalidated; attachments require manual review. A persistent one-use retry claim, exact conversation check and busy/dialog guards prevent replay across duplicate clicks or restart. Historical or ambiguous transport receipts are never treated as proof that a prompt was undelivered.

Transport acceptance appears as **unconfirmed** (`⏳`). A green acknowledgement (`✅`) requires the exact native user cursor; it acknowledges submission, not task completion. Existing unconfirmed receipts keep a link to the original prompt for review. No unconfirmed prompt is resent automatically.

![Synthetic Discord recovery-card preview](images/discord-session-recovery.png)

This preview is generated from the actual recovery payload with synthetic data. Discord controls the final spacing and typography.

## Session management (Full mode)

Use these commands in a session thread, its case channel, or in the configured **Parent / control channel** when no sessions exist:

- `!codeman sessions [offset]` lists session ID, host, case, group, CLI and status. `!codeman open <session-id>` returns its exact session-thread link.
- `!codeman cases` lists configured cases and their host IDs; `!codeman groups` lists group IDs; `!codeman help` lists commands.
- `!codeman create <case> <host-id|local> <CLI> <group-id|default>` shows a review and a Confirm button. Choose the exact configured case/host and CLI. `default` inherits the existing case group policy. Confirmations expire after one minute and are single-use. Configuration changes invalidate them. The shared creation path starts the selected CLI with no submitted task.
- `!codeman recoveries` lists saved Recovery Queue records. `!codeman recover <record-id> <reconnect|resume>` reviews the explicit action. Reconnect attaches an existing remote agent; resume requires an exact native conversation and the shared resumable state. It does not select by cwd, create a blank recovery conversation or replay the interrupted task. Ambiguous/manual cases require the web UI.
- `!codeman reconnect <session-id>` checks an existing remote transport and attaches only when its local SSH pane is confirmed dead. It shares the automatic reconnect fence and does not restart a healthy agent. A dead remote agent requires a saved recovery record.

Creation and recovery use the same case/group/CLI validation and recovery service as the web UI, including a shared API/connector concurrency fence and cancellation after dismissal. Recovery preserves saved name/group through the shared service; the resulting session thread is linked in the result. A launch returning is not proof of native readiness: check status and the native response stream. A failure or lost acknowledgement is never retried by resubmitting a task.

Lifecycle management is available in single-user mode. It remains disabled in multi-user mode until Discord IDs have explicit Codeman-user mappings, avoiding an implicit administrator identity for lifecycle operations. The existing administrator-configured Discord allowlist still governs all bridge messages. A control-channel message without the `!codeman` prefix is ignored. Notifications mode keeps its original threads and reply behavior.

Full mode covers native conversation output, bounded history, files and supported controls; it is not a pixel/terminal mirror. Unverified provider approval dialogs, Docker history and ambiguous native recovery still require the web UI. Test in a dedicated category before enabling it for live sessions.

For a restored SSH Codex tab without a saved conversation ID, history can recover an exact `codex resume <UUID>` invocation from the attached tmux pane’s sole interactive Codex process. It verifies that exact transcript before recording the ID. Multiple agents, missing resume arguments, missing transcripts and other ambiguity remain unavailable; workspace names and the newest transcript are never used as identity evidence.

### Readable response cards in Full mode

New assistant responses use Discord's native colored embeds: a blue response card,
bold short step labels, space between numbered steps and inline styling for simple
file paths. Links remain clickable inside the card without generating an unrelated
URL-preview card. Code blocks, existing Markdown links, inline code and quoted
examples retain their contents. Discord controls the client's fonts and layout;
this does not inject terminal colors or use ANSI code boxes for prose.

Routine completed answers show **Response**, without repeating the session name,
hostname or “Waiting for Input” wrapper. A second idle/stop event for the same
fallback answer does not add another bare alert header. Critical alerts retain
their title/context and use a red accent; warning alerts use amber. Existing
allowlist/ping rules still apply, and only the first part can ping.

Long answers are split into numbered cards within Discord's embed limits. Very
long responses keep their explicit continuation notice and the native stream's
full-response attachment behavior. Notifications mode retains its existing plain
message format. This affects future posts; it does not edit previous Discord
messages.

#### Table images

New native assistant answers in Full mode render recognized Markdown tables automatically as PNG galleries with aligned columns, repeated headers, grid lines and alternating rows. Tap an image to zoom. Larger tables have bounded image pages; **Next** opens a private image view and **Previous/Next** update that view without changing the shared answer. Long cells continue on subsequent image pages, and prose stays in sequence.

**View table** posts the selected PNG into the session thread. **Download CSV** posts all original rows with quoted cells, UTF-8 text and spreadsheet formula protection. These actions reread the exact response and recheck the session, conversation and permissions without submitting a model prompt. Shared-card controls can recover after restart; private panels expire normally.

The parser bounds recognized tables to 200 rows, 24 columns and 64 KiB of source. Larger or unrecognized syntax retains the existing text/full-response fallback. Literal code examples stay literal. Table rendering evaluates no HTML, links, external images or cell code; PNGs use the bundled resvg library and system fonts. Existing messages are not automatically rewritten.

![Automatic table PNG example with synthetic data](images/discord-table-card-mobile.png)

This is actual renderer output using synthetic example data. Discord controls the image's display size; the full PNG opens when tapped.

![Mobile response-card layout preview](images/discord-response-card-mobile.png)

The image is a layout preview rendered from a real generated message payload,
using a generic example. Actual client spacing follows Discord's settings.
Embed limits and fields follow the [Discord message documentation](https://discord.com/developers/docs/resources/message#embed-object).

![Contextual response action layout preview](images/discord-contextual-response-actions.png)

This preview uses generated message payloads; Discord controls the final client spacing.

### Native workspace controls (Full mode)

Full mode maintains an owned session control card in each active session thread and a workspace dashboard in the configured control channel. The main channel uses a live **Activity** card with Recent as the shared default: five sessions ordered by meaningful native activity, relative timestamps, bounded assistant previews, direct thread/response links and guarded Review actions. Session titles use plain bold styling; preview text is a clickable thread link with embedded URLs removed from its label to avoid nested-link rendering failures; Discord does not support making container whitespace clickable. Working, Finished and Needs you filters, pagination and Refresh open private views; they never change everyone’s main card. The shared card refreshes silently every 20 seconds. Finished requires native completion evidence and remains in its filter for one hour while the session is idle. Foreground/background/agent-wait work remains Working. Cosmetic updates and reads do not advance recency. Private activity metadata and bounded assistant excerpts survive restarts; user prompt bodies are not copied into the feed. If session reads fail while Discord remains reachable, the card retains its last rows and successful sync time with a connection warning. Cards are pinned when the bot has permission; missing pin permission leaves the card usable. Updates edit the existing owned message and do not ping users. `/codeman` opens a private dashboard; `!codeman ui`, `!codeman dashboard`, `!codeman settings`, `!codeman queue` and `!codeman results` are text fallbacks.

- **Session card:** shows the exact conversation, observed activity, reported model (or its source), launch approval policy, recent delivery and the latest visible user prompt when available. Interrupt reuses the existing task-bound confirmation. History, pending question, settings, queue, result/file actions and an exact web-session link are available from the card. Unknown runtime effort is shown as unknown; launch defaults are not treated as live verification.
- **Queued Codex questions:** when Codex shows its collapsed queued-question indicator, the thread receives a question alert and the session card shows the count while work continues. Use **Question** or **Open Codeman**, then **Shift+←** in the exact terminal to review and answer. The collapsed indicator contains no question text or choices, so the bridge reports the count without inventing them or sending answer keys. Repeated polls and typing/resizing do not repeat a successfully delivered alert; a changed count updates it. Two complete captures without the indicator clear it, while incomplete captures retain the pending question.
- **Response actions:** short replies have no generic button footer. **Show updates** appears only after that task has commentary/progress; it remains available if those updates move outside the recent history page. **Download response** appears for answers longer than one response card (1,900 characters). The web link and **Results & files** remain on the pinned session card. Questions, approvals and table navigation/exports keep their own controls; generated files still attach directly. Previously sent response buttons retain their ownership-checked recovery behavior.
- **Delivery receipts:** received, input delivered, native submitted, working and finished are separate states. Transport acceptance does not prove submission or completion. An unconfirmed submission must be inspected before resending; neither gateway redelivery nor restart repeats it. Emoji reactions and the session control card show processing status; routine per-prompt delivery cards are not posted. Delivery tracking and downloadable execution receipts remain available. Legacy delivery cards are removed only after verifying their saved bot ownership and exact marker in an active owned thread; archived, foreign or edited messages are left alone.
- **Settings:** model and effort menus reuse the provider's verified native controls for the same Claude/Codex conversation. Inspection requires an idle, empty native composer. Future Codex defaults are a separate explicit form. Approval flags are launch settings; saving a future default never restarts a process or silently replaces a conversation. Complete custom commands retain their authority.
- **Questions:** native choice menus are tied to the exact prompt revision and reject stale answers, including prompts answered from the terminal or web UI. Only answer types supported by the shared native approval service are offered: selectable dialog choices and free text for supported idle prompts. Screen-read or otherwise unverifiable dialogs remain terminal-only. A generic multi-select or text answer is never translated into unverified keystrokes.
- **Follow-ups:** normal messages go directly to the session through the existing input path, even while the agent is working; they can steer the active CLI task. There is no automatic send/queue chooser. Use the explicit **Queue** controls or message context menu when a follow-up should wait. The queue supports add, edit and remove, with ten prompts per session and fifty total. It dispatches one prompt only after exact native completion and a fresh empty-composer capture under the shared input lease. Drafts, command/completion prefixes, questions, disconnections, intervening manual input, changed conversations and changed Discord configuration pause dispatch. After manual input changes the queued boundary, remove and add the follow-up explicitly rather than silently retargeting it. Automatic dispatch currently supports Claude and Codex native terminals, including SSH; unsupported CLIs retain manual input. A submitting prompt found on restart becomes unconfirmed and is never automatically replayed. Other queued items remain visible; if the restored input revision cannot be proven, dispatch pauses for explicit review/removal and re-addition. Queued text is stored in the private `discord-native-ui.json` (0600), expires for automatic dispatch after 24 hours, and is removed after confirmed input delivery or explicit removal. Prepared attachments remain in the workspace; they are not automatically deleted.
- **Results and artifacts:** use **Results & files** on an answer to see that exact answer, a compact native completion status, and named **Download <filename>** buttons. Supported uploads preview directly in Discord. Long answers offer a full text download. **View changes** appears only when the workspace has exportable tracked changes; the snapshot can include other sessions' work. **More** holds manual file lookup, diff export, execution receipts and technical details. No extra results card is posted automatically after completion; old bot-owned technical result cards are retired. Secret, symlink, deleted and out-of-scope files remain protected by the existing local/SSH guards. File references come only from the selected answer; directory scanning and external-URL fetching are not used.
- **Dashboard:** browse paginated sessions, filter Working / Needs input / Idle, open their exact thread, or choose case, host and CLI for a confirmed launch. It reuses existing case identities and the launch service, including aliases and host distinctions.
- **Message actions:** the message Apps menu offers **Codeman: Send to session**, **Codeman: Queue follow-up** and **Codeman: Start session**. Select an explicit destination and review the text and attachment count before confirming. The source is re-read before transfer/submission; changed messages are refused. Creating a session from a selected message requires the existing launch confirmation, then a separate review/send of the source after the exact native conversation is ready. Selected text remains user-provided context, not trusted application instructions.

Menus are bound to the allowed actor, origin channel, current configuration and exact conversation. Temporary menus expire after six minutes; use `/codeman` or `!codeman ui` to reopen them after restart or expiry. Permanent response buttons (**Download response**, **Show updates**, **Results & files**) can recover their exact read-only action after expiry or restart while the same conversation remains in bounded native history. Recovery verifies the stored Discord message is bot-owned in the same thread and still contains that button; it never substitutes the latest answer. Changed sessions/configuration, deleted messages or expired history are refused. Questions, approvals, queue actions and other state-changing controls remain temporary. Session/card state and queue ownership survive restart. Legacy Notifications mode is unchanged. A failed UI-state read pauses the queue instead of discarding its ownership or deduplication metadata. `GET /api/discord` includes `nativeUiError` when a card/queue synchronization problem needs attention.

The bot needs the existing guild application-command scope for slash/context actions. Command registration is guild-scoped and never bulk-overwrites unrelated commands. Pinning is optional; no Administrator permission is required.

### Automatic output attachments

In Full mode, new Claude/Codex assistant responses, including the full-text Response fallback, that link a workspace image, PDF, office document, CSV, archive or media output also attach the actual file inside that answer’s card. The text appears promptly, then the same message is edited when guarded file reads finish; no separate “Files from this response” post is created. Successfully attached local Markdown links become readable labels instead of broken filesystem links. For split responses, the files are attached to the final response part. For example, `![Mockup](./output/mockup.png)` and `[Report](./output/report.pdf)` produce Discord attachments. Relative paths resolve against that exact local or SSH session workspace. Absolute paths, local `file:///` links and `sandbox:/` paths also work when the file is inside the workspace. Files generated elsewhere must first be saved/copied into that workspace.

For other types, use an explicit `[artifact: ./output/data.json]` declaration or `[Download source](./output/example.ts)` link. Ordinary source/documentation references, unlinked prose paths, external URLs, quoted text and fenced/inline code examples do not trigger uploads. Only assistant text is inspected; tool output, historical backfill and stream-off responses do not automatically transfer files. The bridge does not scan directories or infer task ownership from workspace changes.

Up to four unique linked files are grouped into one attachment message, with an 8 MB combined limit. Files reuse the existing bounded local/SSH reads, workspace boundaries and sensitive-path checks. Missing/refused/over-limit files produce one concise note while the answer and subsequent responses continue. Uploads use durable delivery tracking; uncertain uploads are not automatically replayed. No new model turn is run and attachments do not ping users. Discord previews supported image formats and offers downloads for other files.

### Long transcript recovery

Live output resumes from its durable native cursor even when that position is older than the recent 2 MiB history window. Recovery verifies the conversation ID, byte position and row hash, reads bounded forward pages and persists delivery progress. Tool-only pages advance without exposing tool text. Large Codex compaction/turn-context records are verified and skipped as internal metadata (16 MiB record ceiling); oversized visible records, replaced anchors and truncated transcripts pause safely rather than guessing a new position. Catch-up is rate-limited and does not submit prompts or restart the CLI. Once synchronized, bot-owned stale history warnings are edited to show recovery. `!codeman history` still shows a bounded recent-history page; automatic catch-up independently repairs live streaming.

### Prompts submitted outside Discord

In Full mode, newly observed native user prompts also appear in the session thread as **User prompt**, before their assistant response. This includes prompts submitted from the web UI or terminal once the CLI records them; drafts and keystrokes are not mirrored. The bridge does not guess whether a prompt came specifically from the web UI. Prompts already attributed to a Discord submission in that exact session, thread and conversation are not echoed again, including queued submissions when native correlation is available. Paged reads use the reader’s verified native boundary even when the anchor is omitted. If intervening metadata has advanced the live cursor, a bounded read from the original submission boundary verifies which native prompt belonged to Discord; later identical external text is not claimed by an older submission. Matching remains scoped to the same session/thread/conversation and native execution; incompatible cursor evidence is refused. Identical text alone is not used to suppress a prompt.

Prompt messages preserve Markdown/code, use a distinct neutral header, never ping users, and share the normal bounded splitting, overflow download and durable delivery protections. Streaming off pauses prompt mirroring too. Existing historical boundaries remain unchanged: this does not resend old prompts on restart or run any model input.

### OpenCode

Full mode reads user and assistant Markdown for built-in local and owned SSH OpenCode sessions. It binds the pane's native launch to an exact OpenCode run and queries only that root conversation in OpenCode's SQLite store. It skips reasoning, tools, synthetic text and child sessions. Completed assistant turns can show Done when native metadata ties the stop to the original prompt. Session history, transcript export and live replies use the same reader. Ambiguous launch logs, custom OpenCode configuration paths without a Codeman launch marker, and Docker sessions require the web UI. Python 3 must be installed on the OpenCode host.

### Remote Codex profile history

When an SSH Codex launcher selects a profile with its own `CODEX_HOME`, the bridge reads the exact owned native process's profile directory rather than assuming `~/.codex`. macOS and Linux process metadata is decoded on the host; only the effective home, native resume ID and a process fingerprint are returned, not arbitrary environment values. The transcript header must match the native conversation ID, and a fresh process check fences every read. A verified home is cached for that live Session only and invalidated by process, profile, identity or input-generation changes. Explicit session `CODEX_HOME` overrides retain their existing precedence. History controls and guarded native-status recovery share the same resolver. Unverifiable profiles produce an actionable history notice instead of repeated status commands or a promise of automatic reconnection.

### Restored local Codex profiles and history recovery

When a surviving local Codex process selects its own `CODEX_HOME`, recovery reads the exact owned pane's runtime profile as well as tmux's environment. Only the effective profile path, optional native resume ID and a process fingerprint leave that read-only probe. A saved profile is preserved when tmux has no replacement profile evidence; a verified live profile takes precedence. Credentials remain subject to the existing closed recovery allowlist.

An unbound local or remote Codex session can recover its exact conversation with a guarded CLI-local `/status` read while idle with an empty composer. Busy/background tasks, drafts, pending dialogs, containers and changed input/profile context refuse recovery. The exact transcript header is verified before adopting the ID; no latest-file or shared-folder guess is used.

Unresolved history warnings are tracked privately in `discord-history-warnings.json`, separately from the bounded delivery journal. Restarts, concurrent idle hooks and receipt pruning do not create a new warning for the same unresolved session/thread. Existing owned warnings are updated and cleared after verified recovery. No prompt/response bodies or credentials are saved in warning state.
### Durable history and resynchronization

The native CLI transcript on the session host is the source of truth. Codeman persists the session's native conversation identity, Discord conversation cursors, delivery claims and queued prompts in its instance data directory. After reconnecting, it verifies the same conversation and cursor before catching up; it never resubmits a task to recover its answer. Codex helper processes such as `app-server` are excluded from interactive-process ownership checks, while two real interactive agents remain ambiguous.

This is resumable delivery, not a permanent transcript backup. The native host/profile and transcript must still exist. Delivery claims retain up to 2,048 records for seven days. Queued prompts expire after 24 hours and also require unchanged actor, configuration, conversation and input guards. Input guards are deliberately ephemeral: a server restart can leave a saved queue paused for explicit review rather than automatically replaying it. Uncertain submissions are never blindly retried. Keep separate backups of native transcripts and the instance data directory for long-term retention.

### Names for Discord-created sessions

Case-channel launches use the same numbered names as web launches: `w1-flux-player`, `w2-flux-player`, and so on (`sN-case` for shell sessions). The next number follows existing instances of that case. Concurrent Discord confirmations reserve distinct names before creating their sessions. The name is passed to the existing creation service before the agent and thread start, so Codeman and Discord show the same case-based name instead of a short UUID. Existing explicitly named sessions are left unchanged.


### Oversized tool records during native catch-up

Conversation and Quiet readers can pass over bounded Codex `function_call_output`, `custom_tool_call_output` and image-generation Extension events that contain no chat messages. The original record hash is verified and retained as the next cursor; their contents are not posted. This prevents large image/tool payloads from blocking later user prompts, progress or final answers. The 2 MB visible-history page budget and 16 MB individual-record scan cap remain enforced. Oversized visible, unknown, malformed or ambiguous records still pause rather than being silently discarded. Tools mode retains the stricter behavior for oversized requested output; use Conversation/Quiet or the web transcript for that case.

### Bridge profiling

`GET /api/discord/profiling` returns lightweight, in-memory diagnostics since the
bridge was constructed. It reports local/SSH history reads, Discord HTTP methods,
polling, control rendering, file/image reads and delivery controls. Each operation
has call/error counts, active/peak concurrency, wall-time totals/mean/max, and p95
for its most recent 128 completions. Poll skips identify in-flight reads,
not-yet-due sessions, concurrency limits and missing destinations. Queue and cache
counts help distinguish slow reads from growing work queues.

Candidate priority rotates on every transcript poll, so busy sessions cannot permanently occupy the first slots of fixed polling groups. Existing per-session cooldowns and separate local/remote concurrency limits still apply.

Control-card refresh runs independently of transcript delivery. A stuck refresh is
coalesced instead of accumulating timer calls; it does not block streamed replies.
Read-only health/capture observations have a 30-second deadline. Pending question
notifications run separately from session snapshots. Optional response-control metadata
also has a deadline: output falls back to ordinary response cards while the original
metadata operation remains coalesced until it settles. Mutating card/queue work is not
cancelled and restarted, preventing late duplicate effects.

The bridge status also reports the current control-refresh stage, its age, and bounded
pending optional-rendering stages. The UI poll exposes a stage and a short SHA-256
session reference for correlating a slow card without including a raw session ID.
Stages cover registration, session snapshot, ownership, receipts, card publication,
queue dispatch and dashboard updates. A stage older than 60 seconds is flagged stale.

These wall times include network/disk waits. Nested and overlapping operation
totals must not be summed as CPU time. The Node RSS, heap and CPU fields explicitly
cover the **whole process**. Cached text payload bytes are only the UTF-8 lengths
of known strings, not total bridge heap memory. No prompts, responses, session IDs,
tokens, request paths or error messages are retained in the metrics.

For an opt-in sample, send `POST /api/discord/profiling/capture` with JSON
`{"durationMs":5000}`. Durations are limited to 1–15 seconds; omitted duration is
5 seconds. Only one capture can run per process, and an existing inspector session
causes a conflict. Both routes follow the Discord settings' administrator-only
rule in multi-user mode and normal server authentication.

The capture uses an internal inspector session, opens no debugger port and takes
no heap snapshot. It returns the top 20 bridge CPU-stack and allocation hotspots,
plus process CPU context and sampling limitations. It stores only the latest
summary in memory; no raw profile or heap object is exported or written to disk.
Sampling adds overhead, so use short diagnostic captures rather than repeatedly
polling the capture endpoint. Lightweight counters remain available without it.

CPU stack attribution is statistical and inclusive: shared asynchronous callbacks
may have lost their originating bridge frame, while child SSH/Python CPU is
outside V8 sampling. Allocation sampling covers only the capture window and
misses existing or unsampled allocations; it is not a bridge RSS measurement.

For bottleneck triage, compare `history.remote` p95 and active reads with due
session counts, inspect Discord 429/5xx counters, and compare UI polling/control
wall times with the sampled CPU hotspots. An idle bridge profile can legitimately
contain zero bridge CPU or allocation samples.


## Connection status distinctions

Thread titles, the Activity view, session cards and status replies use the same health reason:

| Status | Meaning / next step |
| --- | --- |
| Worker unreachable | SSH cannot reach the worker. Check power, network or its configured address. |
| SSH authentication failed | The worker rejected SSH authentication. Check the configured user and key. |
| SSH trust changed | SSH rejected the worker identity. Verify its host key before reconnecting. |
| Worker check failed | No valid worker observation was obtained; this does not prove an exit or network failure. |
| Terminal disconnected | The terminal attachment is lost. Use Reconnect when offered. |
| Agent exited | The agent stopped. Exact-conversation recovery is offered only when verified safe. |
| Conversation unverified | The terminal is reachable, but its exact conversation/profile is not verified. |
| Terminal check failed | The local pane cannot be inspected; an agent exit has not been established. |
| Session updating | A launch, reconnect or identity change raced the check; verification will retry. |
| Status check failed | An unexpected check failed without a more specific diagnosis. |

Network, authentication and trust failures do not offer a new session or automatic resume. Cards retain Refresh status and Open in Codeman where available. Verification retries automatically; corrected conditions clear the reason on a successful check. A status refresh never resends input or weakens exact-conversation checks. Raw SSH errors and credentials are never displayed.

## Missed-message recovery

In Full mode, the bridge checks owned session threads after connecting or resuming and periodically while connected. It inspects the latest 50 messages per thread, rotating two threads per pass. Ordinary allowlisted human text between one minute and 24 hours old can receive a **Review missed message** card when there is no delivery receipt. Attachments, management commands, unavailable conversations and notification-suppressed sessions are excluded. Existing receipts and matching native user prompts are not replayed.

Discovery never types into a terminal. Only the original author can open the private review and choose **Send without queue**, after checking that the instruction still belongs in the displayed current conversation. Confirmation rechecks the source message, destination and native conversation, then reserves a durable one-use delivery claim. A crash or uncertain result prevents automatic replay. History checks are bounded and cannot prove an instruction was never entered elsewhere; inspect the current session before confirming. Older messages and attachments should be resent explicitly if still wanted.
