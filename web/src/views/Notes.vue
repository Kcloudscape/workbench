<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">备忘便签</h1>
        <p class="page-sub">随手记、待办、备忘，置顶常用的</p>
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
      <div v-else class="empty">{{ noteSearch ? '没有匹配的便签' : '还没有便签，点右上角"新建便签"' }}</div>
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
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api } from '../api';

const NOTE_COLORS = ['blue', 'green', 'amber', 'rose', 'slate'];

const notes = ref([]);
const noteSearch = ref('');
const showNoteModal = ref(false);
const editingNote = ref(null);
const noteForm = reactive({ content: '', color: '' });

const filteredNotes = computed(() => {
  const k = noteSearch.value.trim().toLowerCase();
  if (!k) return notes.value;
  return notes.value.filter(n => n.content.toLowerCase().includes(k));
});

function fmtTime(s) {
  return (s || '').replace('T', ' ').slice(0, 16);
}

async function loadNotes() { notes.value = await api.get('/api/notes'); }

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

onMounted(() => { loadNotes(); });
</script>
