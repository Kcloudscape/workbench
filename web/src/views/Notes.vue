<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">备忘便签</h1>
        <p class="page-sub">随手记与资料摘录：支持标签、关联项目、归档与回收站</p>
      </div>
      <button class="btn primary" @click="openNoteEditor()">+ 新建便签</button>
    </div>

    <!-- 便签墙 -->
    <section class="card">
      <div class="notes-bar">
        <div class="seg" style="margin-bottom:0;flex:0 0 auto;">
          <button v-for="v in views" :key="v.key" class="seg-btn" :class="{ on: view === v.key }" @click="switchView(v.key)">
            {{ v.label }} <span class="seg-count">{{ counts[v.key] }}</span>
          </button>
        </div>
        <input v-model="search" placeholder="搜索便签内容 / 标签 / 项目…" style="width:220px;" />
      </div>

      <div v-if="allTags.length && view !== 'trash'" class="tagbar" style="margin-bottom:12px;">
        <button class="tag-filter" :class="{ on: !tagFilter }" @click="tagFilter = ''">全部标签</button>
        <button v-for="tg in allTags" :key="tg" class="tag-filter" :class="{ on: tagFilter === tg }"
          @click="tagFilter = tagFilter === tg ? '' : tg">#{{ tg }}</button>
      </div>

      <div v-if="filteredNotes.length" class="notes-grid">
        <div v-for="n in filteredNotes" :key="n.id" class="note-card" :class="n.color ? 'nc-' + n.color : 'nc-slate'">
          <div class="note-top">
            <div>
              <span v-if="n.project_name" class="mini-tag">{{ n.project_name }}</span>
            </div>
            <button v-if="view !== 'trash'" class="note-pin" :class="{ on: n.pinned }" :title="n.pinned ? '取消置顶' : '置顶'"
              @click="togglePin(n)">◈</button>
          </div>
          <div class="note-body">{{ n.content }}</div>
          <div v-if="tagList(n.tags).length" class="note-tags">
            <span v-for="tg in tagList(n.tags)" :key="tg" class="tag-chip">#{{ tg }}</span>
          </div>
          <div class="note-foot">
            <span>{{ fmtTime(view === 'trash' ? n.deleted_at : n.updated_at) }}</span>
            <div class="note-acts" :class="{ show: view === 'trash' }">
              <template v-if="view === 'trash'">
                <button @click="restoreNote(n)">恢复</button>
                <button @click="destroyNote(n)">彻底删除</button>
              </template>
              <template v-else>
                <button @click="openNoteEditor(n)">编辑</button>
                <button @click="toggleArchive(n)">{{ n.archived ? '取消归档' : '归档' }}</button>
                <button @click="removeNote(n)">删除</button>
              </template>
            </div>
          </div>
        </div>
      </div>
      <div v-else class="empty">{{ emptyText }}</div>
    </section>

    <!-- 便签编辑弹窗 -->
    <Transition name="fade">
      <div v-if="showNoteModal" class="modal-mask" @click.self="showNoteModal = false">
        <div class="modal pop" style="width:540px;">
          <h3>{{ editingNote ? '编辑便签' : '新建便签' }}</h3>
          <textarea v-model="noteForm.content" rows="5" placeholder="记点什么…" style="margin-bottom:12px;"></textarea>
          <div class="field">
            <label>标签（逗号分隔）</label>
            <input v-model="noteForm.tags" placeholder="如：资料, 灵感" />
          </div>
          <div class="field">
            <label>关联项目</label>
            <SelectMenu v-model="noteForm.project_id" :options="projectOptions" style="width:100%;" />
          </div>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;">
            <span class="small muted">颜色</span>
            <button v-for="c in NOTE_COLORS" :key="c" class="color-dot" :class="['nc-' + c, { sel: noteForm.color === c }]"
              @click="noteForm.color = c"></button>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showNoteModal = false">取消</button>
            <button class="btn primary" @click="saveNote">保存</button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api } from '../api';
import SelectMenu from '../components/SelectMenu.vue';

const NOTE_COLORS = ['blue', 'green', 'amber', 'rose', 'slate'];
const views = [
  { key: 'active', label: '便签' },
  { key: 'archived', label: '已归档' },
  { key: 'trash', label: '回收站' }
];

const notes = ref([]);
const trash = ref([]);
const projects = ref([]);
const view = ref('active');
const search = ref('');
const tagFilter = ref('');
const showNoteModal = ref(false);
const editingNote = ref(null);
const noteForm = reactive({ content: '', color: '', tags: '', project_id: null });

const projectOptions = computed(() => [
  { value: null, label: '不关联项目' },
  ...projects.value.map(p => ({ value: p.id, label: p.name }))
]);

function tagList(tags) { return String(tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean); }
function fmtTime(s) { return (s || '').replace('T', ' ').slice(0, 16); }

const counts = computed(() => ({
  active: notes.value.filter(n => !n.archived).length,
  archived: notes.value.filter(n => n.archived).length,
  trash: trash.value.length
}));

const baseList = computed(() => {
  if (view.value === 'trash') return trash.value;
  if (view.value === 'archived') return notes.value.filter(n => n.archived);
  return notes.value.filter(n => !n.archived);
});

const allTags = computed(() => {
  const set = new Set();
  for (const n of notes.value) for (const tg of tagList(n.tags)) set.add(tg);
  return [...set].sort();
});

const filteredNotes = computed(() => {
  const kw = search.value.trim().toLowerCase();
  return baseList.value.filter(n => {
    if (tagFilter.value && !tagList(n.tags).includes(tagFilter.value)) return false;
    if (!kw) return true;
    return n.content.toLowerCase().includes(kw)
      || (n.tags || '').toLowerCase().includes(kw)
      || (n.project_name || '').toLowerCase().includes(kw);
  });
});

const emptyText = computed(() => {
  if (view.value === 'trash') return trash.value.length ? '没有匹配的便签' : '回收站是空的';
  if (search.value.trim() || tagFilter.value) return '没有匹配的便签';
  if (view.value === 'archived') return '还没有归档的便签';
  return '还没有便签，点右上角"新建便签"';
});

async function loadNotes() {
  [notes.value, trash.value, projects.value] = await Promise.all([
    api.get('/api/notes'),
    api.get('/api/notes?trash=1'),
    api.get('/api/projects')
  ]);
}

function switchView(v) {
  view.value = v;
  tagFilter.value = '';
}

function openNoteEditor(n = null) {
  editingNote.value = n;
  Object.assign(noteForm, n
    ? { content: n.content, color: n.color || '', tags: n.tags || '', project_id: n.project_id ?? null }
    : { content: '', color: '', tags: '', project_id: null });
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

async function toggleArchive(n) {
  await api.put(`/api/notes/${n.id}`, { archived: n.archived ? 0 : 1 });
  await loadNotes();
}

async function removeNote(n) {
  if (!confirm('删除这条便签？会移入回收站，可恢复。')) return;
  await api.del(`/api/notes/${n.id}`);
  await loadNotes();
}

async function restoreNote(n) {
  await api.put(`/api/notes/${n.id}`, { restore: true, archived: 0 });
  await loadNotes();
}

async function destroyNote(n) {
  if (!confirm('彻底删除后无法恢复，确定吗？')) return;
  await api.del(`/api/notes/${n.id}?force=1`);
  await loadNotes();
}

onMounted(() => { loadNotes(); });
</script>
