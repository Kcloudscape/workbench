<template>
  <div>
    <!-- ================= 列表视图：资料夹卡片墙 ================= -->
    <template v-if="!activeLib">
      <div class="row-between page-head">
        <div>
          <h1 class="page-title">资料库</h1>
          <p class="page-sub">把本机的 Markdown 文件夹接进来：卡片式资料夹，点开像翻书一样逐篇阅读，左侧目录随时切换</p>
        </div>
        <button class="btn primary" @click="openForm()">+ 添加资料夹</button>
      </div>

      <div v-if="libsLoading && !libs.length" class="empty">正在加载资料夹…</div>
      <div v-else-if="loadError" class="empty">{{ loadError }}</div>

      <!-- 空状态 -->
      <section v-else-if="!libs.length" class="card lib-empty anim-rise">
        <div class="lib-empty-ico">文</div>
        <h3>还没有资料夹</h3>
        <p class="small muted lib-empty-desc">
          把本机任意文件夹接进来，工作台会把它里面的 Markdown 文档按目录列出来：左侧目录随时切换、正文逐篇阅读，还支持全文搜索。文件只读不写，不会被复制或修改，路径仅保存在本机。
        </p>
        <button class="btn primary" @click="openForm()">+ 添加资料夹</button>
        <div class="lib-empty-hint">比如：项目 wiki 目录、学习笔记文件夹、需求文档目录</div>
      </section>

      <!-- 资料夹卡片墙 -->
      <div v-else class="lib-grid">
        <article v-for="(l, i) in libs" :key="l.id" class="card lib-card anim-rise" :style="{ '--d': Math.min(i, 6) }"
          role="button" tabindex="0" @click="openLib(l)" @keydown.enter="openLib(l)">
          <div class="lib-card-top">
            <div class="lib-icon" :class="{ dead: !l.exists }">{{ (l.name || '?').slice(0, 1) }}</div>
            <div class="lib-card-title">
              <h3>{{ l.name }}</h3>
              <div class="lib-path" :title="l.path">{{ l.path }}</div>
            </div>
          </div>
          <p v-if="l.exists && l.summary" class="lib-desc">{{ l.summary }}</p>
          <p v-if="!l.exists" class="lib-desc dead">路径不可访问：文件夹可能被移动或删除，点「编辑」更新路径</p>
          <div v-if="l.exists" class="lib-stats">
            <span class="lib-stat"><b>{{ l.docCount }}</b> 篇文档</span>
            <span v-if="l.words" class="lib-stat"><b>{{ fmtWords(l.words) }}</b> 字</span>
            <span v-if="l.mtimeText" class="lib-stat">更新于 {{ l.mtimeText }}</span>
          </div>
          <div class="lib-card-foot">
            <button class="btn small primary" @click.stop="openLib(l)">打开阅读</button>
            <div class="spacer"></div>
            <button class="btn small" @click.stop="openForm(l)">编辑</button>
            <button class="btn small danger" @click.stop="removeLib(l)">移除</button>
          </div>
        </article>
      </div>
    </template>

    <!-- ================= 阅读视图 ================= -->
    <template v-else>
      <div class="row-between lib-reader-head anim-rise">
        <div class="lib-head-left">
          <button class="btn small" @click="closeLib">← 资料库</button>
          <div class="lib-head-info">
            <div class="lib-head-name">{{ activeLib.name }}</div>
            <div class="lib-head-sub small muted">
              <template v-if="activeLib.exists">{{ activeLib.docCount }} 篇文档 · {{ fmtWords(activeLib.words) }} 字<template v-if="activeLib.mtimeText"> · 更新于 {{ activeLib.mtimeText }}</template></template>
              <template v-else>路径不可访问</template>
            </div>
          </div>
        </div>
        <div class="lib-head-right">
          <button class="btn small lib-toc-toggle" @click="tocOpen = !tocOpen">{{ tocOpen ? '收起目录' : '目录' }}</button>
          <button class="btn small" @click="refreshLib">刷新</button>
          <button class="btn small" @click="openForm(activeLib)">编辑</button>
        </div>
      </div>

      <div class="lib-reader">
        <!-- 左侧目录 -->
        <aside class="card lib-toc" :class="{ open: tocOpen }">
          <div class="lib-toc-search">
            <input v-model="tocQuery" placeholder="筛选目录 / 全文搜索…" aria-label="筛选目录或全文搜索" />
          </div>

          <!-- 目录组织方式：索引分节 / 文件夹层级 -->
          <div v-if="!tocQuery.trim() && hasIndexView" class="toc-mode seg">
            <button class="seg-btn" :class="{ on: tocMode === 'index' }" @click="setTocMode('index')">索引</button>
            <button class="seg-btn" :class="{ on: tocMode === 'folder' }" @click="setTocMode('folder')">文件夹</button>
          </div>

          <!-- 正常目录 -->
          <nav v-if="!tocQuery.trim()" class="lib-toc-body">
            <button v-if="activeLib.indexPath" class="toc-item" :class="{ on: curDoc === activeLib.indexPath }"
              @click="openDoc(activeLib.indexPath)">
              <span class="toc-item-label">{{ activeLib.indexLabel || '目录索引' }}</span>
              <span class="toc-item-meta">首页</span>
            </button>

            <!-- 索引分节视图 -->
            <template v-if="tocMode === 'index' && hasIndexView">
              <template v-for="g in activeLib.groups || []" :key="g.title">
                <div class="toc-group">{{ g.title }}</div>
                <button v-for="d in g.items" :key="d.path" class="toc-item"
                  :class="{ on: curDoc === d.path }" :title="d.path" @click="openDoc(d.path)">
                  <span class="toc-item-label">{{ d.label }}</span>
                  <span v-if="d.words" class="toc-item-meta">{{ fmtWords(d.words) }}</span>
                </button>
              </template>
            </template>

            <!-- 文件夹层级视图 -->
            <template v-else>
              <template v-for="r in tocRows" :key="(r.type === 'dir' ? 'd:' : 'f:') + r.path">
                <button v-if="r.type === 'dir'" class="toc-dir" :class="{ 'has-active': r.active }"
                  :style="{ paddingLeft: (8 + r.depth * 12) + 'px' }" :title="r.path"
                  :aria-expanded="!r.collapsed" @click="toggleDir(r.path)">
                  <span class="toc-caret" :class="{ open: !r.collapsed }">▸</span>
                  <span class="toc-dir-name">{{ r.name }}</span>
                  <span class="toc-dir-count">{{ r.count }}</span>
                </button>
                <button v-else class="toc-item toc-doc" :class="{ on: curDoc === r.path }"
                  :style="{ paddingLeft: (9 + r.depth * 12) + 'px' }" :title="r.path" @click="openDoc(r.path)">
                  <span class="toc-item-label">{{ r.label }}</span>
                  <span v-if="r.words" class="toc-item-meta">{{ fmtWords(r.words) }}</span>
                </button>
              </template>
            </template>

            <div v-if="!activeLib.docCount" class="empty small">这个资料夹里没有 Markdown 文档</div>
          </nav>

          <!-- 搜索结果 -->
          <nav v-else class="lib-toc-body">
            <template v-if="titleMatches.length">
              <div class="toc-group">标题匹配 · {{ titleMatches.length }}</div>
              <button v-for="m in titleMatches" :key="m.path" class="toc-item" :class="{ on: curDoc === m.path }"
                :title="m.path" @click="openDoc(m.path)">
                <span class="toc-item-label">{{ m.label }}</span>
                <span v-if="m.folder" class="toc-item-meta toc-folder" :title="m.folder">{{ m.folder }}</span>
                <span v-else-if="m.meta" class="toc-item-meta">{{ m.meta }}</span>
              </button>
            </template>
            <div v-if="searching" class="toc-search-tip small muted">正在全文搜索…</div>
            <template v-else-if="fullShown.length">
              <div class="toc-group">全文匹配 · {{ fullShown.length }}</div>
              <button v-for="m in fullShown" :key="m.path" class="toc-item toc-hit" :class="{ on: curDoc === m.path }"
                @click="openDoc(m.path)">
                <span class="toc-item-label">{{ m.title }} <em v-if="m.hits" class="hit-n">{{ m.hits }} 处</em></span>
                <span v-if="folderOf(m.path)" class="toc-snip-folder">{{ folderOf(m.path) }}</span>
                <span v-if="m.snippet" class="toc-snip">{{ m.snippet }}</span>
              </button>
            </template>
            <div v-if="!searching && !titleMatches.length && !fullShown.length" class="empty small">没有匹配的文档</div>
          </nav>
        </aside>

        <!-- 右侧正文 -->
        <article class="card lib-article">
          <div class="lib-article-bar">
            <div class="lib-crumb">
              <span class="muted small">{{ activeLib.name }}</span>
              <template v-if="curFolder">
                <span class="crumb-sep">/</span>
                <span class="lib-crumb-folder muted small" :title="curFolder">{{ curFolder }}</span>
              </template>
              <span class="crumb-sep">/</span>
              <span class="lib-crumb-doc">{{ (curDocInfo && curDocInfo.label) || curDoc }}</span>
            </div>
            <div class="lib-article-acts">
              <button class="btn tiny" :disabled="!prevDoc" @click="prevDoc && openDoc(prevDoc.path)">← 上一篇</button>
              <button class="btn tiny" :disabled="!nextDoc" @click="nextDoc && openDoc(nextDoc.path)">下一篇 →</button>
            </div>
          </div>

          <div v-if="docLoading" class="empty">正在打开…</div>
          <div v-else-if="docError" class="empty">
            <div style="margin-bottom:10px;">{{ docError }}</div>
            <button v-if="activeLib.indexPath || activeLib.ordered.length" class="btn small"
              @click="openDoc(activeLib.indexPath || activeLib.ordered[0].path)">打开其它文档</button>
          </div>
          <template v-else-if="docData">
            <div class="report-md lib-md" v-html="rendered" @click="onArticleClick" @error.capture="onImgError"></div>
            <div v-if="prevDoc || nextDoc" class="lib-pager">
              <button v-if="prevDoc" class="lib-pager-btn" @click="openDoc(prevDoc.path)">
                <span class="small muted">← 上一篇</span>
                <span class="lib-pager-name">{{ prevDoc.label }}</span>
              </button>
              <button v-if="nextDoc" class="lib-pager-btn right" @click="openDoc(nextDoc.path)">
                <span class="small muted">下一篇 →</span>
                <span class="lib-pager-name">{{ nextDoc.label }}</span>
              </button>
            </div>
          </template>
          <div v-else class="empty">从左侧目录选一篇文档开始阅读</div>
        </article>
      </div>
    </template>

    <!-- 添加 / 编辑资料夹 -->
    <div v-if="formOpen" class="modal-mask" @click.self="formOpen = false">
      <div class="modal" style="width:520px;">
        <h3>{{ form.id ? '编辑资料夹' : '添加资料夹' }}</h3>
        <div class="field">
          <label>文件夹路径</label>
          <input v-model.trim="form.path" placeholder="例如 E:\notes\wiki 或 D:/docs/wiki" @keyup.enter="saveLib" />
        </div>
        <div class="field">
          <label>显示名称（可选，默认取文件夹名）</label>
          <input v-model.trim="form.name" placeholder="例如：经费管理系统 Wiki" @keyup.enter="saveLib" />
        </div>
        <div class="field">
          <label>简介（可选）</label>
          <input v-model.trim="form.desc" placeholder="一句话说明这个资料夹" @keyup.enter="saveLib" />
        </div>
        <p v-if="formError" class="lib-form-err">{{ formError }}</p>
        <div class="lib-form-foot">
          <button class="btn" @click="formOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="saveLib">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
        <p class="small muted" style="margin-top:10px;">只读取文件夹里的 .md / .markdown / .txt 文档，不会修改或删除你的任何文件</p>
      </div>
    </div>

    <!-- 图片大图预览 -->
    <Teleport to="body">
      <div v-if="lightbox" class="lib-lightbox" @click="lightbox = ''">
        <img :src="lightbox" alt="" @click.stop />
        <button class="lib-lightbox-close" title="关闭" @click.stop="lightbox = ''">×</button>
      </div>
    </Teleport>

    <!-- 轻提示 -->
    <Transition name="fade">
      <div v-if="toastMsg" class="lib-toast">{{ toastMsg }}</div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api } from '../api';

const route = useRoute();
const router = useRouter();

const libs = ref([]);
const libsLoading = ref(true);
const loadError = ref('');
const ready = ref(false);

const docData = ref(null);
const docLoading = ref(false);
const docError = ref('');

const tocQuery = ref('');
const fullMatches = ref([]);
const searching = ref(false);
const tocOpen = ref(false);
const tocMode = ref('folder');
const openDirs = ref(new Set());

const toastMsg = ref('');
const lightbox = ref('');
const LIB_MEDIA_RE = /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i;
let toastTimer = null;
let searchSeq = 0;
let searchTimer = null;
let docSeq = 0;

const formOpen = ref(false);
const formError = ref('');
const saving = ref(false);
const form = reactive({ id: null, name: '', desc: '', path: '' });

const activeLib = computed(() => {
  const id = Number(route.query.lib) || 0;
  return id ? libs.value.find(l => l.id === id) || null : null;
});
const curDoc = computed(() => String(route.query.doc || ''));

function folderOf(p) {
  const s = String(p || '');
  const i = s.lastIndexOf('/');
  return i > 0 ? s.slice(0, i) : '';
}
const curFolder = computed(() => {
  if (!curDoc.value) return '';
  if (activeLib.value && curDoc.value === activeLib.value.indexPath) return '';
  return folderOf(curDoc.value);
});
const hasIndexView = computed(() => !!(activeLib.value && activeLib.value.indexPath));

// 文件夹层级视图：按折叠状态压平成一维行，便于模板渲染
const tocRows = computed(() => {
  const l = activeLib.value;
  if (!l || !l.tree) return [];
  const expanded = openDirs.value;
  const rows = [];
  const walk = (node, depth) => {
    for (const d of node.dirs || []) {
      const collapsed = !expanded.has(d.path);
      rows.push({
        type: 'dir', path: d.path, name: d.name, count: d.count, depth, collapsed,
        active: !!(curDoc.value && curDoc.value.indexOf(d.path + '/') === 0)
      });
      if (!collapsed) walk(d, depth + 1);
    }
    for (const f of node.docs || []) {
      rows.push({ type: 'doc', path: f.path, label: f.label, words: f.words, depth });
    }
  };
  walk(l.tree, 0);
  return rows;
});

const docMap = computed(() => {
  const m = new Map();
  const l = activeLib.value;
  if (!l) return m;
  if (l.indexPath) {
    m.set(l.indexPath, { path: l.indexPath, label: l.indexLabel || '目录索引', title: l.indexLabel || '目录索引' });
  }
  for (const d of l.ordered || []) m.set(d.path, d);
  return m;
});
const curDocInfo = computed(() => {
  if (docMap.value.has(curDoc.value)) return docMap.value.get(curDoc.value);
  if (docData.value) return { path: docData.value.path, label: docData.value.title || docData.value.name };
  return null;
});

const flatDocs = computed(() => (activeLib.value && activeLib.value.ordered) || []);
const curPos = computed(() => flatDocs.value.findIndex(d => d.path === curDoc.value));
const prevDoc = computed(() => (curPos.value > 0 ? flatDocs.value[curPos.value - 1] : null));
const nextDoc = computed(() => {
  if (!flatDocs.value.length) return null;
  return curPos.value === -1 ? flatDocs.value[0] : flatDocs.value[curPos.value + 1] || null;
});

const allTocItems = computed(() => {
  const l = activeLib.value;
  if (!l) return [];
  const items = [];
  if (l.indexPath) items.push({ path: l.indexPath, label: l.indexLabel || '目录索引', meta: '首页', folder: '' });
  for (const g of l.groups || []) {
    for (const it of g.items) {
      items.push({ path: it.path, label: it.label, meta: it.words ? fmtWords(it.words) + ' 字' : '', folder: folderOf(it.path) });
    }
  }
  return items;
});
const titleMatches = computed(() => {
  const q = tocQuery.value.trim().toLowerCase();
  if (!q) return [];
  return allTocItems.value.filter(i => i.label.toLowerCase().includes(q) || i.path.toLowerCase().includes(q));
});
const fullShown = computed(() => {
  const ids = new Set(titleMatches.value.map(i => i.path));
  return fullMatches.value.filter(m => !ids.has(m.path));
});

// 目录视图偏好与文件夹折叠
function setTocMode(mode) {
  tocMode.value = mode;
  if (activeLib.value) {
    try { localStorage.setItem('wb-lib-tocmode-' + activeLib.value.id, mode); } catch { /* 忽略 */ }
  }
}
function toggleDir(path) {
  const next = new Set(openDirs.value);
  if (next.has(path)) next.delete(path); else next.add(path);
  openDirs.value = next;
}
function expandToDoc(p) {
  const parts = String(p || '').split('/');
  parts.pop();
  if (!parts.length) return;
  const next = new Set(openDirs.value);
  let changed = false;
  let acc = '';
  for (const seg of parts) {
    acc = acc ? acc + '/' + seg : seg;
    if (!next.has(acc)) { next.add(acc); changed = true; }
  }
  if (changed) openDirs.value = next;
}
watch(
  () => [activeLib.value ? activeLib.value.id : 0, curDoc.value],
  ([id, doc], old) => {
    if (!id) return;
    if (!old || old[0] !== id) {
      const saved = localStorage.getItem('wb-lib-tocmode-' + id);
      const lib = activeLib.value;
      tocMode.value = (saved === 'index' || saved === 'folder') ? saved : (lib && lib.indexPath ? 'index' : 'folder');
      openDirs.value = new Set();
    }
    if (doc) expandToDoc(doc);
  },
  { immediate: true }
);

// CommonMark 对紧贴中文标点/引号的 **粗体** 容易漏识别，这里把残留标记补成 <strong>（跳过代码块与行内代码）
function fixStrayBold(html) {
  const saved = [];
  const masked = html.replace(/<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>/gi, m => {
    saved.push(m);
    return '\u0000' + (saved.length - 1) + '\u0000';
  });
  const fixed = masked.replace(/(<[^>]+>)|(\*\*([^*\n<]{1,160}?)\*\*)/g, (m, tag, all, inner) =>
    tag ? tag : '<strong>' + inner + '</strong>');
  return fixed.replace(/\u0000(\d+)\u0000/g, (_, i) => saved[Number(i)]);
}

const rendered = computed(() => {
  const raw = (docData.value && docData.value.content) || '';
  if (!raw) return '';
  const html = fixStrayBold(DOMPurify.sanitize(marked.parse(raw, { gfm: true, async: false })));
  const lib = activeLib.value;
  if (!lib) return html;
  return rewriteDocImages(html, (docData.value && docData.value.path) || curDoc.value, lib.id);
});

function libMediaUrl(libId, rel) {
  return `/api/libraries/${libId}/media?path=${encodeURIComponent(rel)}`;
}

// 把 Markdown 里的图片地址解析为相对当前文档的路径；外部图片 / data URI 返回 null（保持原样），越界或非法协议返回 ''
function resolveDocImage(src, docPath) {
  const s = String(src || '').trim();
  if (!s) return null;
  if (/^(https?:)?\/\//i.test(s) || /^(data|blob):/i.test(s)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '';
  let clean = s.split('#')[0].split('?')[0];
  try { clean = decodeURIComponent(clean); } catch { /* 保留原值 */ }
  const cur = docPath || '';
  const baseDir = cur.includes('/') ? cur.slice(0, cur.lastIndexOf('/')) : '';
  let relPath = clean.replace(/\\/g, '/');
  if (relPath.startsWith('/')) relPath = relPath.slice(1);
  else if (baseDir) relPath = baseDir + '/' + relPath;
  return normRel(relPath) || '';
}

// 正文里的相对路径图片浏览器访问不到，改写为后端 /libraries/:id/media 地址
function rewriteDocImages(html, docPath, libId) {
  if (!html) return '';
  const box = document.createElement('div');
  box.innerHTML = html;
  box.querySelectorAll('img').forEach(img => {
    const raw = (img.getAttribute('src') || '').trim();
    const rel = resolveDocImage(raw, docPath);
    if (rel === null) {
      if (/^https?:\/\//i.test(raw)) {
        img.setAttribute('loading', 'lazy');
        img.setAttribute('referrerpolicy', 'no-referrer');
      }
      return;
    }
    if (!rel) { img.removeAttribute('src'); return; }
    img.setAttribute('src', libMediaUrl(libId, rel));
    img.setAttribute('data-lib-path', rel);
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
  });
  return box.innerHTML;
}

function onImgError(e) {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-lib-path') || img.dataset.broken === '1') return;
  img.dataset.broken = '1';
  const tip = document.createElement('span');
  tip.className = 'lib-img-missing';
  tip.textContent = '图片无法显示：' + (img.getAttribute('alt') || img.dataset.libPath);
  img.replaceWith(tip);
}

function fmtWords(n) {
  n = Number(n) || 0;
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万';
  return n.toLocaleString('zh-CN');
}

function showToast(msg) {
  toastMsg.value = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastMsg.value = ''; }, 2800);
}

function isMobile() {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;
}

function libHasDoc(lib, p) {
  return lib.indexPath === p || (lib.ordered || []).some(d => d.path === p);
}

// 相对路径规范化（与后端一致）
function normRel(p) {
  const parts = [];
  for (const seg of String(p || '').replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

let libsPromise = null;
async function loadLibs(fresh = false) {
  if (!fresh && libsPromise) return libsPromise;
  libsPromise = (async () => {
    try {
      libs.value = await api.get('/api/libraries' + (fresh ? '?fresh=1' : ''));
      loadError.value = '';
    } catch (e) {
      loadError.value = e.message || '加载资料夹失败';
    } finally {
      libsPromise = null;
    }
  })();
  return libsPromise;
}

async function loadDoc(rel, lib) {
  const target = lib || activeLib.value;
  if (!target || !rel) return;
  const seq = ++docSeq;
  lightbox.value = '';
  docLoading.value = true;
  docError.value = '';
  try {
    const r = await api.get(`/api/libraries/${target.id}/doc?path=${encodeURIComponent(rel)}`);
    if (seq !== docSeq) return;
    docData.value = r;
    localStorage.setItem('wb-lib-last-' + target.id, r.path);
    tocOpen.value = false;
    await nextTick();
    window.scrollTo(0, 0);
  } catch (e) {
    if (seq !== docSeq) return;
    docData.value = null;
    docError.value = e.message || '文档打开失败';
  } finally {
    if (seq === docSeq) docLoading.value = false;
  }
}

function openLib(l) {
  if (!l.exists) {
    showToast('这个资料夹的路径无法访问，请点「编辑」更新路径');
    return;
  }
  if (!l.docCount) {
    showToast('这个文件夹里没有 Markdown 文档（支持 .md / .markdown / .txt）');
    return;
  }
  const last = localStorage.getItem('wb-lib-last-' + l.id);
  const doc = (last && libHasDoc(l, last))
    ? last
    : (l.indexPath || (l.ordered[0] && l.ordered[0].path) || '');
  tocOpen.value = false;
  router.push({ path: '/library', query: doc ? { lib: String(l.id), doc } : { lib: String(l.id) } });
}

function openDoc(rel) {
  if (!rel || !activeLib.value) return;
  if (rel === curDoc.value) { tocOpen.value = false; return; }
  router.push({ path: '/library', query: { lib: String(activeLib.value.id), doc: rel } });
}

function closeLib() {
  tocQuery.value = '';
  fullMatches.value = [];
  router.push({ path: '/library' });
}

async function syncFromRoute(initial = false) {
  const libId = Number(route.query.lib) || 0;
  const doc = curDoc.value;
  if (!libId) {
    docData.value = null;
    docError.value = '';
    return;
  }
  const lib = activeLib.value;
  if (!lib) {
    if (initial) {
      showToast('资料夹不存在或已被移除');
      router.replace({ path: '/library' });
    }
    return;
  }
  if (!lib.exists) {
    docData.value = null;
    docError.value = '资料夹路径不可访问：' + lib.path;
    return;
  }
  if (doc) {
    if (docData.value && docData.value.path === doc && !docError.value) return;
    await loadDoc(doc, lib);
    return;
  }
  if (!lib.docCount) {
    docData.value = null;
    docError.value = '这个资料夹里没有 Markdown 文档（支持 .md / .markdown / .txt）';
    return;
  }
  const last = localStorage.getItem('wb-lib-last-' + lib.id);
  const pick = (last && libHasDoc(lib, last)) ? last : (lib.indexPath || (lib.ordered[0] && lib.ordered[0].path) || '');
  if (pick) {
    router.replace({ path: '/library', query: { lib: String(lib.id), doc: pick } });
  } else {
    docError.value = '没有可打开的文档';
  }
}

watch(() => [route.query.lib, route.query.doc], (nv, ov) => {
  if (!ready.value) return;
  if (nv[0] === ov[0] && nv[1] === ov[1]) return;
  tocOpen.value = false;
  syncFromRoute();
});

watch(tocQuery, q => {
  clearTimeout(searchTimer);
  const kw = q.trim();
  if (!kw || !activeLib.value) {
    fullMatches.value = [];
    searching.value = false;
    return;
  }
  const mySeq = ++searchSeq;
  searching.value = true;
  searchTimer = setTimeout(async () => {
    try {
      const r = await api.get(`/api/libraries/${activeLib.value.id}/search?q=${encodeURIComponent(kw)}`);
      if (mySeq === searchSeq) fullMatches.value = r.results || [];
    } catch {
      if (mySeq === searchSeq) fullMatches.value = [];
    } finally {
      if (mySeq === searchSeq) searching.value = false;
    }
  }, 240);
});

async function refreshLib() {
  await loadLibs(true);
  if (!activeLib.value) return;
  if (curDoc.value) await loadDoc(curDoc.value);
  showToast('已刷新');
}

// 正文链接拦截：夹内 .md 直接切换；图片点开大图；外部链接新窗口打开；夹外链接给提示
function onArticleClick(e) {
  const img = e.target && e.target.closest ? e.target.closest('img') : null;
  if (img && !img.dataset.broken) {
    const src = img.getAttribute('src') || '';
    if (src) { e.preventDefault(); lightbox.value = src; return; }
  }
  const a = e.target && e.target.closest ? e.target.closest('a') : null;
  if (!a) return;
  const href = (a.getAttribute('href') || '').trim();
  if (!href) return;
  if (/^(https?:|mailto:)/i.test(href)) {
    e.preventDefault();
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (href.startsWith('#')) return;
  e.preventDefault();
  const rawTarget = href.split('#')[0];
  let target = rawTarget;
  try { target = decodeURIComponent(rawTarget); } catch { /* 保留原值 */ }
  if (!/\.(md|markdown|txt)$/i.test(target)) {
    const mediaRel = resolveDocImage(rawTarget, curDoc.value || '');
    if (mediaRel && LIB_MEDIA_RE.test(mediaRel)) {
      lightbox.value = libMediaUrl(activeLib.value.id, mediaRel);
      return;
    }
    showToast('不是资料夹内的文档链接：' + target);
    return;
  }
  const cur = curDoc.value || '';
  const baseDir = cur.includes('/') ? cur.slice(0, cur.lastIndexOf('/')) : '';
  const resolved = normRel(baseDir ? baseDir + '/' + target : target);
  if (!resolved) {
    showToast('链接指向当前资料夹之外：' + target);
    return;
  }
  if (docMap.value.has(resolved)) {
    openDoc(resolved);
    return;
  }
  showToast('目标文档不在当前资料夹内：' + target);
}

// 添加 / 编辑 / 移除资料夹
function openForm(lib) {
  formError.value = '';
  if (lib) {
    form.id = lib.id;
    form.name = lib.name;
    form.desc = lib.desc || '';
    form.path = lib.path;
  } else {
    form.id = null;
    form.name = '';
    form.desc = '';
    form.path = '';
  }
  formOpen.value = true;
}

async function saveLib() {
  if (!form.path.trim()) { formError.value = '请填写文件夹路径'; return; }
  saving.value = true;
  formError.value = '';
  const editing = !!form.id;
  try {
    const body = { path: form.path.trim(), name: form.name.trim(), desc: form.desc.trim() };
    if (editing) await api.put(`/api/libraries/${form.id}`, body);
    else await api.post('/api/libraries', body);
    formOpen.value = false;
    await loadLibs(true);
    showToast(editing ? '已保存' : '资料夹已添加');
    if (!editing && !curDoc.value) await syncFromRoute();
  } catch (e) {
    formError.value = e.message || '保存失败';
  } finally {
    saving.value = false;
  }
}

async function removeLib(lib) {
  if (!confirm(`移除资料夹「${lib.name}」？\n只会从工作台移除，不会删除或修改你的文件。`)) return;
  try {
    await api.del(`/api/libraries/${lib.id}`);
    await loadLibs(true);
    if (Number(route.query.lib) === lib.id) router.push({ path: '/library' });
    showToast('已从工作台移除（文件未受影响）');
  } catch (e) {
    showToast(e.message || '移除失败');
  }
}

function onKeydown(e) {
  if (e.key === 'Escape' && lightbox.value) lightbox.value = '';
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  await loadLibs();
  libsLoading.value = false;
  ready.value = true;
  await syncFromRoute(true);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  clearTimeout(toastTimer);
  clearTimeout(searchTimer);
});
</script>
