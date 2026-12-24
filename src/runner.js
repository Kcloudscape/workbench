// 项目服务运行管理：本机启动前端 / 后端 / 微服务子进程，收集日志与端口状态
// 说明：命令由用户在本机页面自行配置，通过系统 shell 执行；只监听本机回环地址，避免局域网任意执行命令
const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');

const MAX_LOGS = 400;
const states = new Map();
const pad = n => String(n).padStart(2, '0');
const pad2 = pad;

function nowTime() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}
function nowStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${nowTime()}`;
}
function stripAnsi(s) {
  return String(s || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
}

function getState(id) {
  const key = Number(id);
  let s = states.get(key);
  if (!s) {
    s = {
      status: 'stopped', busy: null, proc: null, taskProc: null, pid: null,
      startedAt: '', endedAt: '', exitCode: null, error: '', stopping: false,
      buildState: 'idle', buildExit: null, logs: [], seq: 0, logBuf: { out: '', err: '' }
    };
    states.set(key, s);
  }
  return s;
}

function appendLog(st, text, level = 'out', tag = '') {
  const clean = stripAnsi(text).replace(/\r/g, '');
  const prefix = tag ? `[${tag}] ` : '';
  st.logs.push({ seq: ++st.seq, t: nowTime(), level, text: prefix + clean });
  if (st.logs.length > MAX_LOGS) st.logs.splice(0, st.logs.length - MAX_LOGS);
}

// 把子进程输出按行切分写入日志
function pipeLines(stream, st, level, tag) {
  if (!stream) return;
  stream.setEncoding('utf8');
  const key = level === 'err' ? 'err' : 'out';
  stream.on('data', chunk => {
    st.logBuf[key] += chunk;
    let idx;
    while ((idx = st.logBuf[key].search(/\r?\n/)) >= 0) {
      const line = st.logBuf[key].slice(0, idx);
      st.logBuf[key] = st.logBuf[key].slice(idx + (st.logBuf[key][idx] === '\r' ? 2 : 1));
      for (const part of line.split('\r')) {
        if (part.trim()) appendLog(st, part.length > 1200 ? part.slice(0, 1200) + '…' : part, level, tag);
      }
    }
    if (st.logBuf[key].length > 6000) {
      appendLog(st, st.logBuf[key].slice(0, 1200), level, tag);
      st.logBuf[key] = '';
    }
  });
  stream.on('end', () => {
    if (st.logBuf[key].trim()) {
      appendLog(st, st.logBuf[key], level, tag);
      st.logBuf[key] = '';
    }
  });
}

function parseEnv(text) {
  const env = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i <= 0) continue;
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

function buildEnv(svc) {
  return {
    ...process.env,
    ...parseEnv(svc.env),
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    BROWSER: 'none'
  };
}

function dirOk(dir) {
  try { return !!dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory(); } catch { return false; }
}

function killTree(child) {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } catch {
      try { child.kill(); } catch { /* 忽略 */ }
    }
  } else {
    try { child.kill('SIGTERM'); } catch { /* 忽略 */ }
  }
}

function spawnCmd(svc, cmd) {
  return spawn(cmd, {
    cwd: svc.dir,
    shell: true,
    windowsHide: true,
    env: buildEnv(svc),
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

// 启动单个服务；opts.build 可覆盖 auto_build（先编译，成功后再启动）
function startService(svc, opts = {}) {
  const st = getState(svc.id);
  if (st.proc) return { ok: true, already: true };
  if (st.busy) return { ok: false, error: st.busy === 'build' ? '正在编译，请稍候' : '正在安装，请稍候' };
  if (!dirOk(svc.dir)) {
    st.status = 'error';
    st.error = `目录不存在：${svc.dir}`;
    appendLog(st, st.error, 'err', 'sys');
    return { ok: false, error: st.error };
  }
  if (!String(svc.start_cmd || '').trim()) {
    const msg = '未配置启动命令';
    st.status = 'error'; st.error = msg;
    return { ok: false, error: msg };
  }

  st.stopping = false;
  st.error = '';
  st.exitCode = null;
  st.startedAt = '';
  st.endedAt = '';
  st.logBuf = { out: '', err: '' };

  const withBuild = opts.build !== undefined ? !!opts.build : !!svc.auto_build;
  if (withBuild && String(svc.build_cmd || '').trim()) {
    return runTask(svc, st, svc.build_cmd, 'build', () => spawnStart(svc, st));
  }
  spawnStart(svc, st);
  return { ok: true, status: st.status };
}

function spawnStart(svc, st) {
  if (st.stopping) return;
  appendLog(st, `» 启动：${svc.start_cmd}  （目录：${svc.dir}）`, 'sys', 'run');
  let child;
  try {
    child = spawnCmd(svc, svc.start_cmd);
  } catch (e) {
    st.status = 'error';
    st.error = `无法启动：${e.message}`;
    st.busy = null;
    appendLog(st, st.error, 'err', 'run');
    return;
  }
  st.proc = child;
  st.pid = child.pid || null;
  st.status = 'running';
  st.busy = null;
  st.startedAt = nowStamp();
  st.endedAt = '';
  st.exitCode = null;
  pipeLines(child.stdout, st, 'out', 'run');
  pipeLines(child.stderr, st, 'err', 'run');
  child.on('error', err => {
    st.error = `启动失败：${err.message}`;
    appendLog(st, st.error, 'err', 'run');
    if (st.proc === child) {
      st.proc = null; st.pid = null; st.status = 'error'; st.endedAt = nowStamp();
    }
  });
  child.on('exit', (code, signal) => {
    if (st.proc !== child) return;
    st.proc = null;
    st.pid = null;
    st.exitCode = code;
    st.endedAt = nowStamp();
    st.busy = null;
    if (st.stopping) {
      st.status = 'stopped';
      appendLog(st, '» 服务已停止', 'sys', 'run');
    } else if (code === 0) {
      st.status = 'exited';
      appendLog(st, '» 进程已结束（退出码 0）', 'sys', 'run');
    } else {
      st.status = 'error';
      st.error = `进程退出，退出码 ${code ?? signal ?? '未知'}`;
      appendLog(st, `» ${st.error}`, 'err', 'run');
    }
    st.stopping = false;
  });
}

// 执行一次性任务（编译 / 安装），不占用服务主进程
function runTask(svc, st, cmd, kind, onDone) {
  if (!dirOk(svc.dir)) {
    const msg = `目录不存在：${svc.dir}`;
    st.status = 'error'; st.error = msg;
    appendLog(st, msg, 'err', kind);
    return { ok: false, error: msg };
  }
  if (kind === 'build') { st.buildState = 'running'; st.buildExit = null; }
  st.busy = kind;
  st.status = kind === 'build' ? 'building' : 'installing';
  st.error = '';
  const label = kind === 'build' ? '编译' : '安装';
  appendLog(st, `» 开始${label}：${cmd}`, 'sys', kind);
  let child;
  try {
    child = spawnCmd(svc, cmd);
  } catch (e) {
    st.busy = null; st.status = 'error'; st.error = `${label}启动失败：${e.message}`;
    appendLog(st, st.error, 'err', kind);
    return { ok: false, error: st.error };
  }
  st.taskProc = child;
  st.logBuf = { out: '', err: '' };
  pipeLines(child.stdout, st, kind === 'build' ? 'out' : 'out', kind);
  pipeLines(child.stderr, st, 'err', kind);
  child.on('error', err => {
    appendLog(st, `${label}失败：${err.message}`, 'err', kind);
  });
  child.on('close', code => {
    if (st.taskProc === child) st.taskProc = null;
    st.busy = null;
    const ok = code === 0;
    if (kind === 'build') { st.buildState = ok ? 'ok' : 'failed'; st.buildExit = code; }
    appendLog(st, ok ? `» ${label}完成` : `» ${label}失败（退出码 ${code}）`, ok ? 'sys' : 'err', kind);
    if (st.stopping) {
      st.status = 'stopped';
      st.stopping = false;
      return;
    }
    if (ok && typeof onDone === 'function') {
      onDone();
      return;
    }
    st.status = ok ? 'stopped' : 'error';
    if (!ok) st.error = `${label}失败，退出码 ${code}`;
  });
  return { ok: true, status: st.status };
}

function buildService(svc) {
  const st = getState(svc.id);
  if (st.proc) return { ok: false, error: '服务正在运行，请先停止再编译' };
  if (st.busy) return { ok: false, error: '已有任务在执行中' };
  if (!String(svc.build_cmd || '').trim()) return { ok: false, error: '未配置编译命令' };
  st.stopping = false; st.error = '';
  return runTask(svc, st, svc.build_cmd, 'build');
}

function installService(svc) {
  const st = getState(svc.id);
  if (st.proc) return { ok: false, error: '服务正在运行，请先停止再安装依赖' };
  if (st.busy) return { ok: false, error: '已有任务在执行中' };
  if (!String(svc.install_cmd || '').trim()) return { ok: false, error: '未配置安装命令' };
  st.stopping = false; st.error = '';
  return runTask(svc, st, svc.install_cmd, 'install');
}

function stopService(id) {
  const st = getState(id);
  if (!st.proc && !st.taskProc) {
    if (st.status === 'error' || st.status === 'exited' || st.status === 'building' || st.status === 'installing') {
      st.status = 'stopped';
    }
    st.busy = null;
    return { ok: true, already: true };
  }
  st.stopping = true;
  st.status = 'stopping';
  if (st.taskProc) {
    appendLog(st, '» 正在终止任务…', 'sys', 'run');
    killTree(st.taskProc);
    st.taskProc = null;
    st.busy = null;
  }
  if (st.proc) {
    appendLog(st, '» 正在停止服务…', 'sys', 'run');
    killTree(st.proc);
    // 兜底：个别进程不响应 taskkill 时，10 秒后强制清理状态
    const child = st.proc;
    setTimeout(() => {
      if (st.proc === child) {
        st.proc = null; st.pid = null; st.status = 'stopped'; st.endedAt = nowStamp();
        appendLog(st, '» 已强制停止', 'sys', 'run');
      }
    }, 10000).unref?.();
  }
  return { ok: true };
}

function stopAll() {
  for (const id of states.keys()) stopService(id);
}

function clearLogs(id) {
  const st = getState(id);
  st.logs = [];
}

function getRuntime(id) {
  const st = states.get(Number(id));
  if (!st) {
    return {
      status: 'stopped', busy: null, pid: null, startedAt: '', endedAt: '', exitCode: null,
      error: '', buildState: 'idle', buildExit: null, seq: 0, running: false
    };
  }
  return {
    status: st.status,
    busy: st.busy,
    pid: st.pid,
    startedAt: st.startedAt,
    endedAt: st.endedAt,
    exitCode: st.exitCode,
    error: st.error,
    buildState: st.buildState,
    buildExit: st.buildExit,
    seq: st.seq,
    running: !!st.proc
  };
}

function getLogs(id, after = 0) {
  const st = states.get(Number(id));
  if (!st) return [];
  const n = Math.max(0, Number(after) || 0);
  return st.logs.filter(l => l.seq > n);
}

function checkPort(port) {
  return new Promise(resolve => {
    const p = Number(port);
    if (!p || p < 1 || p > 65535) return resolve(false);
    const sock = net.connect({ host: '127.0.0.1', port: p });
    let done = false;
    const finish = val => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch { /* 忽略 */ }
      resolve(val);
    };
    sock.setTimeout(600);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
  });
}

module.exports = {
  getState, startService, stopService, stopAll, buildService, installService,
  clearLogs, getRuntime, getLogs, checkPort, dirOk, parseEnv
};
