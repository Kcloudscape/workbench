<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">备忘与分析</h1>
        <p class="page-sub">便签随手记；分析报告可手动撰写，也可让 agent 按 AGENTS.md 提交</p>
      </div>
      <button class="btn primary" @click="openNoteEditor()">+ 新建便签</button>
    </div>

    <!-- 便签墙 -->
    <section class="card">
      <div class="row-between" style="margin-bottom:14px;">
        <div style="font-weight:500;">便签墙 <span class="small muted" style="margin-left:6px;">{{ notes.length }} 条</span></div>
        <input v-model="noteSearch" placeholder="搜索便签…" style="width:200px;" />
      </div>
      <div v-if="filteredNotes.length" class="notes-grid">
        <div v-for="n in filteredNotes" :key="n.id" class="note-card" :class="n.color ? 'nc-' + n.color : 'nc-slate'">
          <div class="note-top">
            <button class="note-pin" :class="{ on: n.pinned }" :title="n.pinned ? '取消置顶' : '置顶'" @click="togglePin(n)">◈</button>
          </div>
          <div class="note-body">{{ n.content }}</div>
          <div class="note-foot">
            <span>{{ fmtTime(n.updated_at) }}</span>
            <div class="note-acts">
              <button @click="openNoteEditor(n)">编辑</button>
              <button @click="removeNote(n)">删除</button>
            </div>
          </div>
        </div>
      </div>
      <div v-else class="empty">{{ noteSearch ? '没有匹配的便签' : '还没有便签，点右上角"新建便签"或直接让 agent 写入' }}</div>
    </section>

    <!-- 分析报告 -->
    <section class="card">
      <div class="row-between" style="margin-bottom:14px;">
        <div style="font-weight:500;">分析报告 <span class="small muted" style="margin-left:6px;">{{ analyses.length }} 篇 · agent 可通过 POST /api/analyses 提交</span></div>
        <button class="btn small" @click="openAnalysisEditor()">+ 写分析</button>
      </div>
      <div v-if="analyses.length" class="ana-list">
        <div v-for="a in analyses" :key="a.id" class="ana-card" @click="viewAnalysis(a.id)">
          <div class="row-between">
            <span class="ana-title">{{ a.title }}</span>
            <span class="mini-tag">{{ a.tag }}</span>
          </div>
          <div class="small muted" style="margin-top:6px;">更新于 {{ fmtTime(a.updated_at) }}</div>
        </div>
      </div>
      <div v-else class="empty">还没有分析报告——在项目里让 agent 复盘时，它会按 AGENTS.md 自动提交到这里</div>
    </section>

    <!-- 便签编辑弹窗 -->
    <Transition name="fade">
      <div v-if="showNoteModal" class="modal-mask" @click.self="showNoteModal = false">
        <div class="modal pop">
          <h3>{{ editingNote ? '编辑便签' : '新建便签' }}</h3>
          <textarea v-model="noteForm.content" rows="6" placeholder="记点什么…" style="margin-bottom:10px;"></textarea>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;">
            <span class="small muted">颜色</span>
            <button v-for="c in NOTE_COLORS" :key="c" class="color-dot" :class="['nc-' + c, { sel: noteForm.color === c }]" @click="noteForm.color = c"></button>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showNoteModal = false">取消</button>
            <button class="btn primary" @click="saveNote">保存</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 分析详情/编辑弹窗 -->
    <Transition name="fade">
      <div v-if="detail" class="modal-mask" @click.self="closeAnalysis">
        <div class="modal pop" style="width:720px;">
          <template v-if="editingAnalysis">
            <div class="field"><label>标题</label><input v-model="anaForm.title" /></div>
            <div class="field" style="width:200px;"><label>标签</label><input v-model="anaForm.tag" placeholder="如：项目复盘" /></div>
            <textarea v-model="anaForm.content" rows="16" class="hide-sb" style="font-family:Consolas,monospace;font-size:13px;margin-bottom:12px;"></textarea>
          </template>
          <template v-else>
            <div class="row-between" style="margin-bottom:12px;">
              <h3 style="display:flex;align-items:center;gap:10px;">
                {{ detail.title }}<span class="mini-tag">{{ detail.tag }}</span>
              </h3>
              <div>
                <button class="btn small" @click="startEditAnalysis">编辑</button>
                <button class="btn small" style="margin-left:6px;" @click="download">导出 md</button>
                <button class="btn small" style="margin-left:6px;" @click="closeAnalysis">关闭</button>
              </div>
            </div>
            <div class="report-md hide-sb" style="max-height:60vh;overflow-y:auto;" v-html="rendered"></div>
          </template>
          <div v-if="editingAnalysis" style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="editingAnalysis = false">取消</button>
            <button class="btn primary" @click="saveAnalysis">保存</button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api } from '../api';

const NOTE_COLORS = ['blue', 'green', 'amber', 'rose', 'slate'];

const notes = ref([]);
const noteSearch = ref('');
const showNoteModal = ref(false);
const editingNote = ref(null);
const noteForm = reactive({ content: '', color: '' });

const analyses = ref([]);
const detail = ref(null);
const editingAnalysis = ref(false);
const anaForm = reactive({ title: '', tag: '', content: '' });

const filteredNotes = computed(() => {
  const k = noteSearch.value.trim().toLowerCase();
  if (!k) return notes.value;
  return notes.value.filter(n => n.content.toLowerCase().includes(k));
});

const rendered = computed(() => DOMPurify.sanitize(marked.parse(detail.value?.content || '')));

function fmtTime(s) {
  return (s || '').replace('T', ' ').slice(0, 16);
}

async function loadNotes() { notes.value = await api.get('/api/notes'); }
async function loadAnalyses() { analyses.value = await api.get('/api/analyses'); }

function openNoteEditor(n = null) {
  editingNote.value = n;
  Object.assign(noteForm, n ? { content: n.content, color: n.color || '' } : { content: '', color: '' });
  showNoteModal.value = true;
}

async function saveNote() {
  if (!noteForm.content.trim()) return alert('便签内容不能为空');
  if (editingNote.value) {
    await api.put(`/api/notes/${editingNote.value.id}`, { ...noteForm });
  } else {
    await api.post('/api/notes', { ...noteForm });
  }
  showNoteModal.value = false;
  await loadNotes();
}

async function togglePin(n) {
  await api.put(`/api/notes/${n.id}`, { pinned: n.pinned ? 0 : 1 });
  await loadNotes();
}

async function removeNote(n) {
  if (!confirm('删除这条便签？')) return;
  await api.del(`/api/notes/${n.id}`);
  await loadNotes();
}

async function viewAnalysis(id) {
  detail.value = await api.get(`/api/analyses/${id}`);
  editingAnalysis.value = false;
}

function openAnalysisEditor() {
  detail.value = { title: '', tag: '', content: '' };
  Object.assign(anaForm, { title: '', tag: '', content: '' });
  editingAnalysis.value = true;
}

function startEditAnalysis() {
  Object.assign(anaForm, { title: detail.value.title, tag: detail.value.tag, content: detail.value.content });
  editingAnalysis.value = true;
}

function closeAnalysis() {
  detail.value = null;
  editingAnalysis.value = false;
}

async function saveAnalysis() {
  if (!anaForm.title.trim()) return alert('标题不能为空');
  if (!anaForm.content.trim()) return alert('内容不能为空');
  if (detail.value.id) {
    detail.value = await api.put(`/api/analyses/${detail.value.id}`, { ...anaForm });
  } else {
    detail.value = await api.post('/api/analyses', { ...anaForm });
  }
  editingAnalysis.value = false;
  await loadAnalyses();
}

function download() {
  const blob = new Blob([detail.value.content], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${detail.value.title}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

onMounted(() => { loadNotes(); loadAnalyses(); });
</script>
