/** Native OpenCode permission authority for a Codeman-owned launch. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveTmuxSocketName } from './config/instance.js';
import { getCli } from './config/cli-registry/registry.js';
import { readDiscordOpenCodeHistory } from './discord-opencode-history.js';
import { DISCORD_PANE_PROCESS_PROBE, REMOTE_CODEX_ENV_READER } from './discord-remote-conversation.js';
import { runDiscordRemoteRead } from './discord-file-transfers.js';
import { shellescape, withRemotePathBootstrap } from './remote-hosts.js';
import type { Session } from './session.js';
import { remoteTmuxLocation } from './tmux-manager.js';

export type OpenCodePermissionDecision = 'once' | 'reject' | 'always';

export interface OpenCodePermission {
  id: string;
  revision: string;
  permission: string;
  patterns: string[];
  always: string[];
}

const execute = promisify(execFile);
const resolving = new WeakSet<Session>();

// Run where OpenCode owns the socket. Neither its password nor raw permission
// metadata leaves this process. The HTTP API cannot be inferred from pane text.
export const OPENCODE_PERMISSION_SCRIPT =
  DISCORD_PANE_PROCESS_PROBE +
  REMOTE_CODEX_ENV_READER +
  String.raw`
import base64,hashlib,urllib.parse,urllib.request
def live():
 rows=subprocess.check_output(['tmux','-L',loc['socket'],'list-panes','-t',loc['sessionName'],
  '-F','#{pane_pid} #{pane_dead}'],text=True,timeout=3).splitlines()
 return rows==[str(root)+' 0']
def stamp(pid):
 if sys.platform=='linux':return proc_stamp(pid)
 return subprocess.check_output(['ps','-ww','-p',str(pid),'-o','lstart=','-o','command='],text=True,timeout=3)
pids=[]
for candidate in owned:
 try:argv=shlex.split(procs[candidate][1])
 except ValueError:continue
 if argv and os.path.basename(argv[0])=='opencode':pids.append(candidate)
if len(pids)!=1 or not live():raise Exception('OpenCode pane unavailable')
pid=pids[0]
start=stamp(pid)
env=runtime_environment(pid,(b'CODEMAN_OPENCODE_PERMISSION_SESSION',b'OPENCODE_SERVER_PASSWORD'))
secret=env.get('OPENCODE_SERVER_PASSWORD','')
if env.get('CODEMAN_OPENCODE_PERMISSION_SESSION')!=s['session'] or not re.fullmatch(r'[a-f0-9]{64}',secret):
 print('null');sys.exit(0)
if sys.platform=='linux':
 sockets=set()
 for fd in os.listdir(f'/proc/{pid}/fd'):
  try:target=os.readlink(f'/proc/{pid}/fd/{fd}')
  except FileNotFoundError:continue
  match=re.fullmatch(r'socket:\[(\d+)\]',target)
  if match:sockets.add(match[1])
 with open(f'/proc/{pid}/net/tcp') as net:
  ports={int(fields[1].split(':')[1],16) for fields in map(str.split,net) if
    len(fields)>=10 and fields[1].startswith('0100007F:') and fields[3]=='0A' and fields[9] in sockets}
else:
 result=subprocess.run(['/usr/sbin/lsof','-w','-nP','-a','-p',str(pid),'-iTCP','-sTCP:LISTEN','-Fn'],
   capture_output=True,text=True,timeout=3)
 ports={int(m) for m in re.findall(r'^n127\.0\.0\.1:(\d+)$',result.stdout,re.M)}
if len(ports)!=1:
 print('null');sys.exit(0)
base='http://127.0.0.1:'+str(ports.pop())
scope='?'+urllib.parse.urlencode({'directory':os.path.realpath(s['workspace'])})
auth='Basic '+base64.b64encode(('opencode:'+secret).encode()).decode()
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
def api(path,decision=None):
 req=urllib.request.Request(base+path+scope,headers={'Authorization':auth,'Content-Type':'application/json'},
  data=json.dumps({'reply':decision}).encode() if decision else None)
 with opener.open(req,timeout=2) as res:
  raw=res.read(262145)
 if len(raw)>262144:raise Exception('OpenCode permission response limit')
 return json.loads(raw)
def requests():
 rows=api('/permission')
 if not isinstance(rows,list):raise Exception('Invalid OpenCode permissions')
 return [p for p in rows if isinstance(p,dict) and p.get('sessionID')==s['native']]
def fields(values):
 if not isinstance(values,list) or len(values)>20:return None
 if any(not isinstance(x,str) or len(x)>300 or not x.strip() or re.search(r'[\x00-\x1f\x7f]',x) for x in values):return None
 return values
pending=requests()
item=pending[0] if len(pending)==1 else None
if not item or not re.fullmatch(r'per_[A-Za-z0-9]{1,96}',str(item.get('id'))) or not live() or stamp(pid)!=start:
 print('null');sys.exit(0)
permission=item.get('permission')
patterns=fields(item.get('patterns'))
always=fields(item.get('always')) or []
if not isinstance(permission,str) or not re.fullmatch(r'[A-Za-z0-9._:-]{1,72}',permission) or not patterns:
 print('null');sys.exit(0)
digest=hashlib.sha256((str(pid)+':'+start+':'+json.dumps(item,sort_keys=True)).encode()).hexdigest()
if s.get('action'):
 if item['id']!=s.get('request') or digest!=s.get('revision') or s['action'] not in ('once','reject','always'):
  print('false');sys.exit(0)
 if s['action']=='always' and not always:
  print('false');sys.exit(0)
 if not live() or stamp(pid)!=start:
  print('false');sys.exit(0)
 result=api('/permission/'+item['id']+'/reply',s['action'])
 print(json.dumps(result is True and not any(p['id']==item['id'] for p in requests()) and live() and stamp(pid)==start))
else:
 print(json.dumps(dict(id=item['id'],revision=digest,permission=permission,patterns=patterns,always=always)))
`;

async function openCodePermissionOperation(
  session: Session,
  current: () => boolean,
  answer?: { id: string; revision: string; action: OpenCodePermissionDecision }
): Promise<unknown> {
  const remote = session.remote;
  const generation = session.inspectionGeneration;
  const samePane = () =>
    session.remote === remote &&
    session.inspectionGeneration === generation &&
    !session.paneExit &&
    !session.paneLifecycleInFlight;
  const valid = () => current() && samePane();
  if (
    getCli(session.mode)?.capabilities.nativePermissionApi !== 'opencode-http' ||
    session.isAdopted ||
    session.docker ||
    remote?.owned === false ||
    !session.muxName ||
    !valid()
  )
    return null;
  if (!session.nativeResumeId && !answer) await readDiscordOpenCodeHistory(session);
  const id = session.nativeResumeId;
  if (!id || !/^ses_[a-zA-Z0-9]{1,96}$/.test(id) || !valid()) return null;
  const location = remote
    ? remoteTmuxLocation(remote, session.id)
    : { socket: resolveTmuxSocketName(), sessionName: session.muxName };
  const args = JSON.stringify({
    location,
    session: session.id,
    native: id,
    workspace: remote?.remotePath ?? session.workingDir,
    ...(answer && { request: answer.id, revision: answer.revision, action: answer.action }),
  });
  const raw = remote
    ? await runDiscordRemoteRead(
        remote,
        withRemotePathBootstrap('python3 -c ' + shellescape(OPENCODE_PERMISSION_SCRIPT) + ' ' + shellescape(args))
      )
    : (await execute('python3', ['-c', OPENCODE_PERMISSION_SCRIPT, args], { timeout: 10000, maxBuffer: 64 * 1024 }))
        .stdout;
  // The old inbox item can clear as soon as the native decision takes effect.
  if (!samePane() || (!answer && !current()) || session.nativeResumeId !== id) return null;
  return JSON.parse(String(raw)) as unknown;
}

export async function nativeOpenCodePermission(
  session: Session,
  current: () => boolean
): Promise<OpenCodePermission | undefined> {
  try {
    return ((await openCodePermissionOperation(session, current)) as OpenCodePermission | undefined) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function answerNativeOpenCodePermission(
  session: Session,
  record: OpenCodePermission,
  action: OpenCodePermissionDecision,
  current: () => boolean
): Promise<boolean> {
  if (resolving.has(session) || !current()) return false;
  resolving.add(session);
  try {
    const confirmed =
      (await openCodePermissionOperation(session, current, {
        id: record.id,
        revision: record.revision,
        action,
      })) === true;
    if (confirmed) session.noteNativeOpenCodePermissionResolved();
    return confirmed;
  } catch {
    return false;
  } finally {
    resolving.delete(session);
  }
}
