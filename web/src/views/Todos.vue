<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">待办任务</h1>
        <p class="page-sub">收件箱随手记，今日焦点推进；支持标签、重复任务与批量处理，完成后可一键转为改动记录</p>
      </div>
      <div class="small muted" style="font-variant-numeric:tabular-nums;">
        今日 {{ counts.today }} · 收件箱 {{ counts.inbox }} · 待办 {{ counts.active }}
      </div>
    </div>

    <!-- 快速添加 -->
    <section class="card todo-add anim-rise">
      <div style="display:flex;gap:10px;align-items:center;">
        <span class="cp-mode rec">＋</span>
        <input v-model="addForm.content" class="todo-add-input" placeholder="要做什么？回车快速添加（默认进收件箱）"
          @keyup.enter="addTodo" />
      </div>
      <div class="todo-add-row">
        <DatePicker v-model="addForm.due_date" noMax placeholder="截止日期（可选）" style="width:176px;" />
        <SelectMenu v-model="addForm.project_id" :options="projectOptions" placeholder="关联项目（可选）" style="width:164px;" />
        <SelectMenu v-model="addForm.repeat" :options="repeatOptions" style="width:112px;" />
        <div class="seg" style="margin-bottom:0;">
          <button v-for="p in PRIORITIES" :key="p.v" class="seg-btn" :class="{ on: addForm.priority === p.v }"
            @click="addForm.priority = p.v">{{ p.label }}</button>
        </div>
        <input v-model="addForm.tags" placeholder="标签，逗号分隔" style="flex:1 1 140px;min-width:110px;" @keyup.enter="addTodo" />
        <button class="btn primary small" @click="addTodo">添加待办</button>
      </div>
    </section>

    <!-- 页签 + 搜索 + 批量 -->
    <div class="todo-toolbar anim-rise" style="--d:1;">
      <div class="seg" style="margin-bottom:0;">
        <button v-for="t in tabs" :key="t.key" class="seg-btn" :class="{ on: curTab === t.key }" @click="curTab = t.key">
          {{ t.label }} <span v-if="counts[t.key] !== undefined" class="seg-count">{{ counts[t.key] }}</span>
        </button>
      </div>
      <div class="todo-tools">
        <input v-model="search" placeholder="搜索内容 / 标签 / 项目…" style="width:200px;" />
        <button class="btn small" :class="{ primary: batchMode }" @click="toggleBatch">{{ batchMode ? '退出批量' : '批量' }}</button>
      </div>
    </div>

    <div v-if="allTags.length" class="tagbar anim-rise" style="--d:1;">
      <button class="tag-filter" :class="{ on: !tagFilter }" @click="tagFilter = ''">全部标签</button>
      <button v-for="tg in allTags" :key="tg" class="tag-filter" :class="{ on: tagFilter === tg }"
        @click="tagFilter = tagFilter === tg ? '' : tg">#{{ tg }}</button>
    </div>

    <!-- 列表 -->
    <section class="card anim-rise" style="--d:2;">
      <div v-if="batchMode && shown.length" class="batch-bar">
        <span class="small muted">已选 {{ selected.length }} 项</span>
        <button class="linklike" @click="toggleSelectAllShown">{{ allSelected ? '取消全选' : '全选当前' }}</button>
        <div style="flex:1;"></div>
        <button class="btn tiny" :disabled="!selected.length" @click="batchComplete">标记完成</button>
        <button class="btn tiny danger" :disabled="!selected.length" @click="batchDelete">删除</button>
      </div>

      <div v-if="shown.length" class="todo-list">
        <div v-for="t in shown" :key="t.id" class="todo-item" :class="{ done: t.done, overdue: isOverdue(t), picked: batchMode && isSelected(t.id) }">
          <button v-if="batchMode" class="batch-check" :class="{ on: isSelected(t.id) }" @click="toggleSelect(t.id)">{{ isSelected(t.id) ? '✓' : '' }}</button>

          <template v-if="editingId !== t.id">
            <button class="todo-check" :class="{ on: t.done }" :title="t.done ? '标记未完成' : '完成'" @click="toggleDone(t)">
              {{ t.done ? '✓' : '' }}
            </button>
            <button class="prio-dot" :class="'p' + t.priority" :title="'优先级：' + prioLabel(t.priority) + '（点击切换）'"
              @click="cyclePriority(t)"></button>
            <div class="todo-content">
              <div class="todo-text">{{ t.content }}</div>
              <div class="todo-meta">
                <span v-if="t.project_name" class="mini-tag">{{ t.project_name }}</span>
                <span v-if="t.due_date" class="todo-due" :class="{ late: isOverdue(t) && !t.done }">{{ dueLabel(t) }}</span>
                <span v-for="tg in tagList(t.tags)" :key="tg" class="tag-chip">#{{ tg }}</span>
                <span v-if="t.repeat" class="tag-chip">↻ {{ repeatLabel(t.repeat) }}</span>
                <span v-if="t.done && t.done_date" class="small muted">完成于 {{ t.done_date }}</span>
              </div>
            </div>
            <div class="todo-acts">
              <button v-if="!t.done && t.project_id" class="linklike" @click="toLog(t)">转改动记录</button>
              <button class="linklike" @click="startEdit(t)">编辑</button>
              <button class="linklike danger" @click="removeTodo(t)">删除</button>
            </div>
          </template>

          <!-- 行内编辑 -->
          <template v-else>
            <div style="flex:1;">
              <input v-model="editForm.content" style="margin-bottom:8px;" @keyup.enter="saveEdit" />
              <div class="todo-edit-row">
                <DatePicker v-model="editForm.due_date" noMax placeholder="截止日期（可选）" style="width:176px;" />
                <SelectMenu v-model="editForm.project_id" :options="projectOptions" placeholder="关联项目" style="width:150px;" />
                <SelectMenu v-model="editForm.repeat" :options="repeatOptions" style="width:112px;" />
                <div class="seg" style="margin-bottom:0;">
                  <button v-for="p in PRIORITIES" :key="p.v" class="seg-btn" :class="{ on: editForm.priority === p.v }"
                    @click="editForm.priority = p.v">{{ p.label }}</button>
                </div>
                <input v-model="editForm.tags" placeholder="标签，逗号分隔" style="flex:1;min-width:110px;" @keyup.enter="saveEdit" />
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button class="btn small" @click="cancelEdit">取消</button>
                <button class="btn primary small" @click="saveEdit">保存</button>
              </div>
            </div>
          </template>
        </div>
      </div>
      <div v-else class="empty">{{ emptyText }}</div>
    </section>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api, todayStr } from '../api';
import SelectMenu from '../components/SelectMenu.vue';
import DatePicker from '../components/DatePicker.vue';

const PRIORITIES = [{ v: 2, label: '高' }, { v: 1, label: '中' }, { v: 0, label: '低' }];
const repeatOptions = [
  { value: '', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' }
];
const tabs = [
  { key: 'today', label: '今日' },
  { key: 'inbox', label: '收件箱' },
  { key: 'upcoming', label: '即将到来' },
  { key: 'done', label: '已完成' }
];

const todos = ref([]);
const projects = ref([]);
const curTab = ref('today');
const search = ref('');
const tagFilter = ref('');
const batchMode = ref(false);
const selected = ref([]);
const addForm = reactive({ content: '', due_date: '', project_id: null, priority: 1, tags: '', repeat: '' });
const editingId = ref(null);
const editForm = reactive({ content: '', due_date: '', project_id: null, priority: 1, tags: '', repeat: '' });

const projectOptions = computed(() => projects.value.map(p => ({ value: p.id, label: p.name })));

function isOverdue(t) { return !t.done && t.due_date && t.due_date < todayStr(); }
function dueLabel(t) {
  if (!t.due_date) return '';
  const diff = Math.round((new Date(t.due_date + 'T00:00:00') - new Date(todayStr() + 'T00:00:00')) / 86400000);
  if (t.done) return t.due_date;
  if (diff === 0) return '今天到期';
  if (diff === 1) return '明天到期';
  if (diff < 0) return `逾期 ${-diff} 天`;
  return `${t.due_date} 到期`;
}
function prioLabel(v) { return { 2: '高', 1: '中', 0: '低' }[v] || '中'; }
function tagList(tags) { return String(tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean); }
function repeatLabel(r) { return { daily: '每天', weekly: '每周', monthly: '每月' }[r] || ''; }

function tabList(list) {
  const today = todayStr();
  const active = list.filter(t => !t.done);
  if (curTab.value === 'today') return active.filter(t => t.due_date && t.due_date <= today);
  if (curTab.value === 'inbox') return active.filter(t => !t.due_date);
  if (curTab.value === 'upcoming') return active.filter(t => t.due_date && t.due_date > today);
  return list.filter(t => t.done);
}

const shown = computed(() => {
  const kw = search.value.trim().toLowerCase();
  return tabList(todos.value).filter(t => {
    if (tagFilter.value && !tagList(t.tags).includes(tagFilter.value)) return false;
    if (!kw) return true;
    return t.content.toLowerCase().includes(kw)
      || (t.tags || '').toLowerCase().includes(kw)
      || (t.project_name || '').toLowerCase().includes(kw);
  });
});

const counts = computed(() => {
  const today = todayStr();
  const active = todos.value.filter(t => !t.done);
  return {
    today: active.filter(t => t.due_date && t.due_date <= today).length,
    inbox: active.filter(t => !t.due_date).length,
    upcoming: active.filter(t => t.due_date && t.due_date > today).length,
    done: todos.value.filter(t => t.done).length,
    active: active.length
  };
});

const allTags = computed(() => {
  const set = new Set();
  for (const t of todos.value) for (const tg of tagList(t.tags)) set.add(tg);
  return [...set].sort();
});

const emptyText = computed(() => {
  if (search.value.trim() || tagFilter.value) return '没有匹配的待办，换个关键词或清除筛选试试';
  return {
    today: '今天没有到期待办，去收件箱看看或新增一条',
    inbox: '收件箱是空的，随手记的待办会落在这里',
    upcoming: '没有安排到未来的待办',
    done: '还没有已完成的待办'
  }[curTab.value];
});

async function loadAll() {
  [todos.value, projects.value] = await Promise.all([
    api.get('/api/todos'),
    api.get('/api/projects')
  ]);
  const ids = new Set(todos.value.map(t => t.id));
  selected.value = selected.value.filter(id => ids.has(id));
  if (curTab.value === 'done' && !todos.value.some(t => t.done) && batchMode.value) batchMode.value = false;
}

async function addTodo() {
  if (!addForm.content.trim()) return alert('请填写待办内容');
  await api.post('/api/todos', {
    content: addForm.content,
    due_date: addForm.due_date || null,
    project_id: addForm.project_id || null,
    priority: addForm.priority,
    tags: addForm.tags,
    repeat: addForm.repeat
  });
  addForm.content = '';
  addForm.tags = '';
  await loadAll();
}

async function toggleDone(t) {
  await api.put(`/api/todos/${t.id}`, { done: t.done ? 0 : 1 });
  await loadAll();
}

async function cyclePriority(t) {
  await api.put(`/api/todos/${t.id}`, { priority: (t.priority + 2) % 3 });
  await loadAll();
}

function startEdit(t) {
  editingId.value = t.id;
  Object.assign(editForm, {
    content: t.content,
    due_date: t.due_date || '',
    project_id: t.project_id,
    priority: t.priority,
    tags: t.tags || '',
    repeat: t.repeat || ''
  });
}

function cancelEdit() { editingId.value = null; }

async function saveEdit() {
  if (!editForm.content.trim()) return alert('内容不能为空');
  await api.put(`/api/todos/${editingId.value}`, {
    content: editForm.content,
    due_date: editForm.due_date || null,
    project_id: editForm.project_id || null,
    priority: editForm.priority,
    tags: editForm.tags,
    repeat: editForm.repeat
  });
  editingId.value = null;
  await loadAll();
}

async function removeTodo(t) {
  if (!confirm(`删除待办「${t.content}」？`)) return;
  await api.del(`/api/todos/${t.id}`);
  await loadAll();
}

// 完成（或未完成）的待办转为对应项目的改动记录，然后删除待办
async function toLog(t) {
  if (!confirm(`将「${t.content}」转为项目「${t.project_name}」的改动记录？转后该待办会被删除。`)) return;
  await api.post('/api/logs', { project_id: t.project_id, log_date: todayStr(), type: '功能建设', title: t.content });
  await api.del(`/api/todos/${t.id}`);
  await loadAll();
}

// ---------- 批量操作 ----------
function toggleBatch() {
  batchMode.value = !batchMode.value;
  selected.value = [];
}

function isSelected(id) { return selected.value.includes(id); }

function toggleSelect(id) {
  if (isSelected(id)) selected.value = selected.value.filter(x => x !== id);
  else selected.value = [...selected.value, id];
}

const allSelected = computed(() => shown.value.length > 0 && shown.value.every(t => selected.value.includes(t.id)));

function toggleSelectAllShown() {
  const shownIds = shown.value.map(t => t.id);
  if (allSelected.value) selected.value = selected.value.filter(id => !shownIds.includes(id));
  else selected.value = [...new Set([...selected.value, ...shownIds])];
}

async function batchComplete() {
  const ids = selected.value.filter(id => {
    const t = todos.value.find(x => x.id === id);
    return t && !t.done;
  });
  if (!ids.length) return alert('所选待办都已完成');
  await Promise.all(ids.map(id => api.put(`/api/todos/${id}`, { done: 1 })));
  selected.value = [];
  batchMode.value = false;
  await loadAll();
}

async function batchDelete() {
  if (!selected.value.length) return;
  if (!confirm(`删除选中的 ${selected.value.length} 条待办？`)) return;
  const ids = [...selected.value];
  await Promise.all(ids.map(id => api.del(`/api/todos/${id}`)));
  selected.value = [];
  batchMode.value = false;
  await loadAll();
}

onMounted(loadAll);
</script>
