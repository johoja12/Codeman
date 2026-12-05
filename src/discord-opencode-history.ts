/** Read OpenCode's native messages for a proven pane, without returning settings, tool arguments or tool output. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Session } from './session.js';
import { resolveTmuxSocketName } from './config/instance.js';
import { DISCORD_PANE_PROCESS_PROBE, REMOTE_CODEX_ENV_READER } from './discord-remote-conversation.js';
import { remoteTmuxLocation } from './tmux-manager.js';
import { runDiscordRemoteRead } from './discord-file-transfers.js';
import { shellescape, withRemotePathBootstrap } from './remote-hosts.js';
import type { DiscordHistory, DiscordHistoryTurn } from './discord-history.js';
import { hashDiscordPrompt, type DiscordNativeExecution } from './discord-native-execution.js';

const execute = promisify(execFile);
const idPattern = /^ses_[a-zA-Z0-9]{1,96}$/;
interface OpenCodeHistoryRow extends DiscordHistoryTurn {
  id: string;
  parent?: string;
  tools?: { completed: number; failed: number };
  finish?: 'stop' | 'error' | 'interrupted' | 'running';
}
interface OpenCodeBinding {
  fingerprint: string;
  run: string;
  id: string;
  inode: string;
  offset: number;
}
interface OpenCodePacket {
  binding: OpenCodeBinding;
  rows: OpenCodeHistoryRow[];
  priorUser?: OpenCodeHistoryRow;
  partial: boolean;
  hasMore: boolean;
}
const bindings = new WeakMap<Session, OpenCodeBinding>();

export const OPENCODE_HISTORY_SCRIPT =
  DISCORD_PANE_PROCESS_PROBE +
  REMOTE_CODEX_ENV_READER +
  String.raw`
import sqlite3,hashlib,stat,datetime,urllib.parse
pattern=r'ses_[A-Za-z0-9]{1,96}'
def live_pane():
 rows=subprocess.check_output(['tmux','-L',loc['socket'],'list-panes','-t',loc['sessionName'],
  '-F','#{pane_pid} #{pane_dead}'],text=True,timeout=4).splitlines()
 return rows==[str(root)+' 0']
if not live_pane():raise Exception('OpenCode pane unavailable')
names=[]
for candidate in owned:
 try:argv=shlex.split(procs[candidate][1])
 except ValueError:continue
 if argv and os.path.basename(argv[0])=='opencode':names.append(candidate)
if len(names)!=1:raise Exception('OpenCode pane identity unavailable')
pid=names[0]
def stamp():
 if sys.platform=='linux':return proc_stamp(pid)
 return subprocess.check_output(['ps','-ww','-p',str(pid),'-o','lstart=','-o','command='],text=True,timeout=4)
before=stamp()
fingerprint=hashlib.sha256((str(root)+':'+str(pid)+':'+before).encode()).hexdigest()
env=runtime_environment(pid,(b'HOME',b'XDG_DATA_HOME',b'OPENCODE_CONFIG'))
marker=env.get('OPENCODE_CONFIG','')
if not re.fullmatch(r'/tmp/codeman-opencode\.[A-Za-z0-9]+/opencode\.json',marker):
 raise Exception('OpenCode launch marker unavailable')
base=env.get('XDG_DATA_HOME') or os.path.join(env.get('HOME',''),'.local','share')
if not os.path.isabs(base):raise Exception('Invalid OpenCode data home')
directory=os.path.realpath(s['workspace'])
dbfile=os.path.join(base,'opencode','opencode.db')
if not stat.S_ISREG(os.stat(dbfile).st_mode):raise Exception('OpenCode database unavailable')
limit=2*1024*1024
with open(os.path.join(base,'opencode','log','opencode.log'),'rb') as log:
 meta=os.fstat(log.fileno())
 inode=str(meta.st_dev)+':'+str(meta.st_ino)
 b=s.get('binding') or {}
 known=(b.get('fingerprint')==fingerprint and b.get('inode')==inode and
        isinstance(b.get('offset'),int) and 0<=meta.st_size-b['offset']<=limit)
 start=b['offset'] if known else max(0,meta.st_size-limit)
 log.seek(start)
 raw=log.read(min(meta.st_size-start,limit))
 # Leave a partial final line for the next read.
 end=raw.rfind(b'\n')
 offset=start+end+1
 lines=raw[:end+1].decode('utf-8','replace').splitlines()
 if not known and start:lines=lines[1:]
 def run_id(line):
  m=re.search(r'\brun=([a-f0-9]{8,32})\b',line)
  return m[1] if m else None
 if known:
  run=b['run']
 else:
  runs={run_id(line) for line in lines if line.endswith('message=loading path='+marker)}-{None}
  if len(runs)!=1:raise Exception('OpenCode launch log is unavailable or ambiguous')
  run=runs.pop()
 ids={b['id']} if known else set()
 for line in lines:
  if run_id(line)!=run:continue
  m=re.search(r'\bmessage=(?:created id=|loop session\.id=)('+pattern+r')\b',line)
  if m:ids.add(m[1])
  if len(ids)>32:raise Exception('OpenCode run has too many session candidates')
if not ids:raise Exception('OpenCode conversation has not appeared')
def cursor(key,rowid,mid):
 return key+':'+str(rowid)+':'+hashlib.sha256(mid.encode()).hexdigest()[:16]
def timestamp(ms):
 return datetime.datetime.fromtimestamp(ms/1000,datetime.timezone.utc).isoformat().replace('+00:00','Z')
with sqlite3.connect('file:'+urllib.parse.quote(dbfile,safe='/')+'?mode=ro',uri=True,timeout=1) as db:
 db.execute('begin')
 roots=[(cid,cwd) for cid,cwd in db.execute(
  'select id,directory from session where parent_id is null and id in ('+','.join('?' for _ in ids)+')',tuple(ids))]
 if len(roots)!=1 or os.path.realpath(roots[0][1])!=directory:raise Exception('OpenCode conversation is ambiguous')
 ident=roots[0][0]
 if s.get('id') and s['id']!=ident:raise Exception('OpenCode conversation changed')
 after=s.get('after')
 if after:
  m=re.fullmatch(re.escape(ident)+r':([0-9]{1,16}):[a-f0-9]{16}',after)
  if not m:raise Exception('OpenCode cursor changed')
  boundary=int(m[1])
  row=db.execute('select id from message where session_id=? and rowid=?',(ident,boundary)).fetchone()
  if not row or cursor(ident,boundary,row[0])!=after:raise Exception('OpenCode cursor changed')
  records=db.execute('select rowid,id,time_created,substr(data,1,32769) from message where session_id=? and rowid>? order by rowid limit 161',(ident,boundary)).fetchall()
  partial=False
  more=len(records)>160
  records=records[:160]
 else:
  records=db.execute('select rowid,id,time_created,substr(data,1,32769) from message where session_id=? order by rowid desc limit 161',(ident,)).fetchall()
  partial=len(records)>160
  more=False
  records=list(reversed(records[:160]))
 total=0
 def project(row):
  global total
  num,mid,created,payload=row
  if len(payload)>32768:raise Exception('OpenCode message metadata limit')
  m=json.loads(payload);role=m.get('role')
  if role not in ('user','assistant') or m.get('summary') is True:return None
  status=None
  if role=='assistant':
   error=m.get('error')
   finished=bool(m.get('time',{}).get('completed'))
   if not finished:return False
   status='interrupted' if isinstance(error,dict) and error.get('name')=='MessageAbortedError' else 'error' if error else 'stop' if m.get('finish')=='stop' else 'running'
  # Select visible text only. Never project reasoning, tool data, attachments or generated context.
  parts=db.execute("""select substr(json_extract(data,'$.text'),1,65537) from part
    where session_id=? and message_id=? and json_extract(data,'$.type')='text'
    and not coalesce(json_extract(data,'$.synthetic'),0) and not coalesce(json_extract(data,'$.ignored'),0)
    order by id limit 65""",(ident,mid)).fetchall()
  if len(parts)>64 or any(len(value or '')>65536 for value, in parts):raise Exception('OpenCode message size limit')
  text='\n\n'.join(value for value, in parts if isinstance(value,str) and value.strip())
  total+=len(text.encode())
  if total>512*1024:raise Exception('OpenCode history size limit')
  tools=None
  if s.get('includeTools') and role=='assistant' and status=='running' and m.get('finish')=='tool-calls' and not text:
   counts=dict(db.execute("""select json_extract(data,'$.state.status'),count(*) from part
    where session_id=? and message_id=? and json_extract(data,'$.type')='tool'
    and json_extract(data,'$.state.status') in ('completed','error') group by 1""",(ident,mid)))
   tools=dict(completed=counts.get('completed',0),failed=counts.get('error',0))
  return dict(id=mid,cursor=cursor(ident,num,mid),role=role,text=text,timestamp=timestamp(created),parent=m.get('parentID'),finish=status,tools=tools,
    phase=('commentary' if status=='running' else 'final_answer') if role=='assistant' else None)
 rows=[]
 for row in records:
  item=project(row)
  if item is False:
   # Do not deliver streaming text or skip over it on the next poll.
   more=False;break
  if item:rows.append(item)
 prior=None
 if records:
  row=db.execute("""select rowid,id,time_created,substr(data,1,32769) from message
    where session_id=? and rowid<? and json_extract(data,'$.role')='user' order by rowid desc limit 1""",(ident,records[0][0])).fetchone()
  if row:prior=project(row)
if stamp()!=before or not live_pane():raise Exception('OpenCode pane process changed')
print(json.dumps(dict(binding=dict(fingerprint=fingerprint,run=run,id=ident,inode=inode,offset=offset),rows=rows,priorUser=prior,partial=partial,hasMore=more)))
`;

export function parseOpenCodeHistory(
  raw: string,
  after?: string
): { history: DiscordHistory; binding: OpenCodeBinding } {
  const packet = JSON.parse(raw) as OpenCodePacket;
  const binding = packet.binding;
  if (!idPattern.test(binding.id) || !/^[a-f0-9]{64}$/.test(binding.fingerprint))
    throw new Error('Invalid OpenCode history');
  const users = new Map<string, DiscordNativeExecution>();
  const turns: DiscordHistoryTurn[] = [];
  for (const row of [...(packet.priorUser ? [packet.priorUser] : []), ...packet.rows]) {
    if (
      !row.cursor.startsWith(binding.id + ':') ||
      typeof row.text !== 'string' ||
      !['user', 'assistant'].includes(row.role)
    )
      throw new Error('Invalid OpenCode history row');
    if (row.role === 'user' && row.text.trim()) {
      users.set(row.id, { userCursor: row.cursor, promptHash: hashDiscordPrompt(row.text), state: 'submitted' });
    } else if (row.role === 'assistant' && row.parent) {
      const proof = users.get(row.parent);
      if (proof && proof.state !== 'completed') {
        proof.state =
          row.finish === 'stop'
            ? 'completed'
            : row.finish === 'error'
              ? 'execution_error'
              : row.finish === 'interrupted'
                ? 'interrupted'
                : 'running';
        proof.timestamp = row.timestamp;
        proof.cursor = row.cursor;
      }
    }
    if (row !== packet.priorUser && row.text.trim()) {
      turns.push({
        cursor: row.cursor,
        role: row.role,
        text: row.text,
        timestamp: row.timestamp,
        ...(row.phase ? { phase: row.phase } : {}),
      });
    } else if (row.role === 'assistant' && row.finish === 'running' && row.tools) {
      const { completed, failed } = row.tools;
      if (completed || failed) {
        turns.push({
          cursor: row.cursor,
          role: 'tool',
          text: `OpenCode tool calls: ${completed} completed${failed ? `, ${failed} failed` : ''}.`,
          timestamp: row.timestamp,
        });
      }
    }
  }
  return {
    binding,
    history: {
      conversationId: binding.id,
      turns,
      executions: [...users.values()],
      partial: packet.partial,
      verifiedAfter: after,
      scannedCursor: packet.rows.at(-1)?.cursor,
      hasMore: packet.hasMore,
    },
  };
}

export async function readDiscordOpenCodeHistory(
  session: Session,
  { after, includeTools }: { after?: string; includeTools?: boolean } = {}
): Promise<DiscordHistory> {
  if (!session.muxName || session.isAdopted || session.docker || session.remote?.owned === false)
    throw new Error('OpenCode managed pane identity unavailable');
  const remote = session.remote;
  const generation = session.inspectionGeneration;
  const id = session.nativeResumeId ?? session.openCodeConfig?.continueSession;
  const loc = remote
    ? remoteTmuxLocation(remote, session.id)
    : {
        socket: resolveTmuxSocketName(),
        sessionName: session.muxName,
      };
  const args = JSON.stringify({
    location: loc,
    workspace: remote?.remotePath ?? session.workingDir,
    id,
    after,
    includeTools: includeTools === true,
    binding: bindings.get(session),
  });
  const raw = remote
    ? await runDiscordRemoteRead(
        remote,
        withRemotePathBootstrap('python3 -c ' + shellescape(OPENCODE_HISTORY_SCRIPT) + ' ' + shellescape(args))
      )
    : (await execute('python3', ['-c', OPENCODE_HISTORY_SCRIPT, args], { timeout: 10000, maxBuffer: 4 * 1024 * 1024 }))
        .stdout;
  const { history, binding } = parseOpenCodeHistory(String(raw), after);
  if (
    session.remote !== remote ||
    session.inspectionGeneration !== generation ||
    (session.nativeResumeId && session.nativeResumeId !== history.conversationId)
  )
    throw new Error('OpenCode pane changed during history read');
  bindings.set(session, binding);
  if (!session.nativeResumeId) session.setNativeResumeId(history.conversationId);
  return history;
}
