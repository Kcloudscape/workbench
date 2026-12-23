<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">待办任务</h1>
        <p class="page-sub">收件箱随手记，今日焦点推进；可关联项目，完成后一键转为改动记录</p>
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
      <div style="display:flex;gap:10px;margin-top:10px;align-items:center;flex-wrap:wrap;">
        <input type="date" v-model="addForm.due_date" style="width:150px;" />
        <SelectMenu v-model="addForm.project_id" :options="projectOptions" placeholder="关联项目（可选）" style="width:170px;" />
        <div class="seg" style="margin-bottom:0;">
          <button v-for="p in PRIORITIES" :key="p.v" class="seg-btn" :class="{ on: addForm.priority === p.v }"
            style="padding:5px 14px;" @click="addForm.priority = p.v">{{ p.label }}</button>
        </div>
        <div style="flex:1;"></div>
        <button class="btn primary small" @click="addTodo">添加待办</button>
      </div>
    </section>

    <!-- 页签 -->
    <div class="seg anim-rise" style="--d:1;margin-bottom:14px;">
      <button v-for="t in tabs" :key="t.key" class="seg-btn" :class="{ on: curTab === t.key }" @click="curTab = t.key">
        {{ t.label }} <span v-if="counts[t.key] !== undefined" class="seg-count">{{ counts[t.key] }}</span>
      </button>
    </div>

    <!-- 列表 -->
    <section class="card anim-rise" style="--d:2;">
      <div v-if="shown.length" class="todo-list">
        <div v-for="t in shown" :key="t.id" class="todo-item" :class="{ done: t.done, overdue: isOverdue(t) }">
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
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <input type="date" v-model="editForm.due_date" style="width:150px;" />
                <SelectMenu v-model="editForm.project_id" :options="projectOptions" placeholder="关联项目" style="width:170px;" />
                <div class="seg" style="margin-bottom:0;">
                  <button v-for="p in PRIORITIES" :key="p.v" class="seg-btn" :class="{ on: editForm.priority === p.v }"
                    style="padding:5px 12px;font-size:12px;" @click="editForm.priority = p.v">{{ p.label }}</button>
                </div>
                <div style="flex:1;"></div>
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

const PRIORITIES = [{ v: 2, label: '高' }, { v: 1, label: '中' }, { v: 0, label: '低' }];
const tabs = [
  { key: 'today', label: '今日' },
  { key: 'inbox', label: '收件箱' },
  { key: 'upcoming', label: '即将到来' },
  { key: 'done', label: '已完成' }
];

const todos = ref([]);
const projects = ref([]);
const curTab = ref('today');
const addForm = reactive({ content: '', due_date: '', project_id: null, priority: 1 });
const editingId = ref(null);
const editForm = reactive({ content: '', due_date: '', project_id: null, priority: 1 });

const projectOptions = computed(() => projects.value.map(p => ({ value: p.id, label: p.name })));

function isOverdue(t) { return !t.done && t.due_date && t.due_date < todayStr(); }
function dueLabel(t) {
  if (!t.due_date) return '';
  const diff = Math.round((new Date(t.due_date) - new Date(todayStr())) / 86400000);
  if (t.done) return t.due_date;
  if (diff === 0) return '今天到期';
  if (diff === 1) return '明天到期';
  if (diff < 0) return `逾期 ${-diff} 天`;
  return `${t.due_date} 到期`;
}
function prioLabel(v) { return { 2: '高', 1: '中', 0: '低' }[v] || '中'; }

const shown = computed(() => {
  const today = todayStr();
  const active = todos.value.filter(t => !t.done);
  if (curTab.value === 'today') return active.filter(t => t.due_date && t.due_date <= today);
  if (curTab.value === 'inbox') return active.filter(t => !t.due_date);
  if (curTab.value === 'upcoming') return active.filter(t => t.due_date && t.due_date > today);
  return todos.value.filter(t => t.done);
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

const emptyText = computed(() => ({
  today: '今天没有到期待办，去收件箱看看或新增一条',
  inbox: '收件箱是空的，随手记的待办会落在这里',
  upcoming: '没有安排到未来的待办',
  done: '还没有已完成的待办'
})[curTab.value]);

async function loadAll() {
  [todos.value, projects.value] = await Promise.all([
    api.get('/api/todos'),
    api.get('/api/projects')
  ]);
}

async function addTodo() {
  if (!addForm.content.trim()) return alert('请填写待办内容');
  await api.post('/api/todos', {
    content: addForm.content,
    due_date: addForm.due_date || null,
    project_id: addForm.project_id || null,
    priority: addForm.priority
  });
  addForm.content = '';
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
  Object.assign(editForm, { content: t.content, due_date: t.due_date || '', project_id: t.project_id, priority: t.priority });
}

function cancelEdit() { editingId.value = null; }

async function saveEdit() {
  if (!editForm.content.trim()) return alert('内容不能为空');
  await api.put(`/api/todos/${editingId.value}`, {
    content: editForm.content,
    due_date: editForm.due_date || null,
    project_id: editForm.project_id || null,
    priority: editForm.priority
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

onMounted(loadAll);
</script>
