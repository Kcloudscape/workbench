<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">AI 活动雷达</h1>
        <p class="page-sub">各 AI 平台活动/积分聚合 + 每日签到打卡记录（签到需到各平台页面手动完成，这里负责记录）</p>
      </div>
      <div style="display:flex;gap:8px;">
        <button class="btn" @click="openPlatformEditor()">+ 添加平台</button>
        <button class="btn primary" @click="openActivityEditor()">+ 添加活动</button>
      </div>
    </div>

    <!-- 今日签到汇总 -->
    <section class="card rad-summary anim-rise">
      <div class="rad-summary-main">
        <span class="rad-big">{{ checkedCount }}<span class="rad-total"> / {{ platforms.length }}</span></span>
        <span class="small muted">今日已签平台</span>
      </div>
      <div v-if="platforms.length" class="rad-summary-chips">
        <span v-for="p in platforms" :key="p.id" class="rad-chip" :class="[p.todayChecked ? 'on' : '']"
          :title="p.todayChecked ? `${p.name} 今日已签` : `${p.name} 今日未签`">
          {{ p.name }}<i v-if="p.todayChecked">✓</i>
        </span>
      </div>
    </section>

    <!-- 平台卡片 -->
    <section v-if="platforms.length" class="rad-grid">
      <div v-for="(p, i) in platforms" :key="p.id" class="card rad-card" :class="'rc-' + (p.color || 'blue')" :style="{ '--d': i * 0.05 + 's' }">
        <div class="row-between">
          <div class="rad-name"><i class="rad-dot"></i>{{ p.name }}</div>
          <div class="rad-acts">
            <button class="linklike" @click="openPlatformEditor(p)">编辑</button>
            <button class="linklike danger" @click="removePlatform(p)">删除</button>
          </div>
        </div>
        <div class="rad-stats">
          <div class="rad-stat"><b>{{ p.streak }}</b><span>连续天数</span></div>
          <div class="rad-stat"><b>{{ p.total }}</b><span>累计签到</span></div>
        </div>
        <div class="rad-dots" :title="'近 14 天打卡记录'">
          <span v-for="d in last14" :key="d" class="rad-dot-cell" :class="{ on: p.dateSet.has(d) }"></span>
        </div>
        <div class="rad-btns">
          <button class="btn primary small" :disabled="p.todayChecked" @click="doCheckin(p)">
            {{ p.todayChecked ? '今日已签 ✓' : '打卡' }}
          </button>
          <a v-if="p.checkin_url" class="btn small" :href="p.checkin_url" target="_blank" rel="noopener">去签到 ↗</a>
          <a v-if="p.url" class="btn small ghost" :href="p.url" target="_blank" rel="noopener">官网</a>
        </div>
      </div>
    </section>
    <section v-else class="card"><div class="empty">还没有平台，点右上角"添加平台"</div></section>

    <!-- 活动列表 -->
    <section class="card">
      <div class="row-between" style="margin-bottom:14px;">
        <div style="font-weight:500;">平台活动 <span class="small muted" style="margin-left:6px;">{{ activities.length }} 条 · agent 也可按 AGENTS.md 提交</span></div>
        <button class="btn small" @click="openActivityEditor()">+ 添加活动</button>
      </div>
      <div v-if="activities.length" class="rad-act-list">
        <div v-for="a in activities" :key="a.id" class="rad-act">
          <span class="mini-tag">{{ a.platform || '未知平台' }}</span>
          <a v-if="a.url" :href="a.url" target="_blank" rel="noopener" class="rad-act-title">{{ a.title }} ↗</a>
          <span v-else class="rad-act-title">{{ a.title }}</span>
          <span v-if="a.reward" class="small rad-reward">{{ a.reward }}</span>
          <span class="small muted rad-act-date">{{ a.end_date ? '截止 ' + a.end_date : '长期有效' }}</span>
          <button class="linklike danger rad-act-del" @click="removeActivity(a)">删除</button>
        </div>
      </div>
      <div v-else class="empty">还没有活动记录——发现免费积分/token 额度等活动时手动添加，或让 agent 整理后按 AGENTS.md 提交</div>
    </section>

    <!-- 平台编辑弹窗 -->
    <Transition name="fade">
      <div v-if="showPlatformModal" class="modal-mask" @click.self="showPlatformModal = false">
        <div class="modal pop">
          <h3>{{ editingPlatform ? '编辑平台' : '添加平台' }}</h3>
          <div class="field"><label>名称</label><input v-model="platformForm.name" placeholder="如：Kimi" /></div>
          <div class="field"><label>官网地址（可选）</label><input v-model="platformForm.url" placeholder="https://..." /></div>
          <div class="field"><label>签到入口（可选）</label><input v-model="platformForm.checkin_url" placeholder="https://... " /></div>
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;">
            <span class="small muted">颜色</span>
            <button v-for="c in COLORS" :key="c" class="color-dot" :class="['nc-' + c, { sel: platformForm.color === c }]" @click="platformForm.color = c"></button>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showPlatformModal = false">取消</button>
            <button class="btn primary" @click="savePlatform">保存</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 活动编辑弹窗 -->
    <Transition name="fade">
      <div v-if="showActivityModal" class="modal-mask" @click.self="showActivityModal = false">
        <div class="modal pop">
          <h3>{{ editingActivity ? '编辑活动' : '添加活动' }}</h3>
          <div class="form-row">
            <div class="field" style="flex:0 1 150px;margin-bottom:12px;"><label>平台</label><input v-model="activityForm.platform" placeholder="如：豆包" /></div>
            <div class="field" style="flex:1 1 220px;margin-bottom:12px;"><label>活动标题</label><input v-model="activityForm.title" placeholder="如：签到领积分" /></div>
          </div>
          <div class="field"><label>活动链接（可选）</label><input v-model="activityForm.url" placeholder="https://..." /></div>
          <div class="field"><label>奖励说明（可选）</label><input v-model="activityForm.reward" placeholder="如：每日 10 万 token" /></div>
          <div class="form-row" style="margin-bottom:14px;">
            <div class="field" style="flex:1 1 160px;margin-bottom:0;"><label>开始日期</label><DatePicker v-model="activityForm.start_date" noMax placeholder="开始日期（可选）" style="width:100%;" /></div>
            <div class="field" style="flex:1 1 160px;margin-bottom:0;"><label>截止日期</label><DatePicker v-model="activityForm.end_date" noMax placeholder="截止日期（可选）" style="width:100%;" /></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showActivityModal = false">取消</button>
            <button class="btn primary" @click="saveActivity">保存</button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api, todayStr } from '../api';
import DatePicker from '../components/DatePicker.vue';

const COLORS = ['blue', 'green', 'amber', 'rose', 'slate'];

const platforms = ref([]);
const activities = ref([]);
const showPlatformModal = ref(false);
const editingPlatform = ref(null);
const platformForm = reactive({ name: '', url: '', checkin_url: '', color: 'blue' });
const showActivityModal = ref(false);
const editingActivity = ref(null);
const activityForm = reactive({ platform: '', title: '', url: '', reward: '', start_date: '', end_date: '' });

const checkedCount = computed(() => platforms.value.filter(p => p.todayChecked).length);

// 近 14 天日期（含今天，旧→新排列）
const last14 = computed(() => {
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push(todayStr(d));
  }
  return out;
});

async function loadAll() {
  const list = await api.get('/api/ai/platforms');
  platforms.value = list.map(p => ({ ...p, dateSet: new Set(p.recent) }));
  activities.value = await api.get('/api/ai/activities');
}

function openPlatformEditor(p = null) {
  editingPlatform.value = p;
  Object.assign(platformForm, p
    ? { name: p.name, url: p.url, checkin_url: p.checkin_url, color: p.color || 'blue' }
    : { name: '', url: '', checkin_url: '', color: 'blue' });
  showPlatformModal.value = true;
}

async function savePlatform() {
  if (!platformForm.name.trim()) return alert('平台名称不能为空');
  if (editingPlatform.value) {
    await api.put(`/api/ai/platforms/${editingPlatform.value.id}`, { ...platformForm });
  } else {
    await api.post('/api/ai/platforms', { ...platformForm });
  }
  showPlatformModal.value = false;
  await loadAll();
}

async function removePlatform(p) {
  if (!confirm(`删除平台「${p.name}」？其打卡记录将一并删除`)) return;
  await api.del(`/api/ai/platforms/${p.id}`);
  await loadAll();
}

async function doCheckin(p) {
  await api.post('/api/ai/checkin', { id: p.id });
  await loadAll();
}

function openActivityEditor(a = null) {
  editingActivity.value = a;
  Object.assign(activityForm, a
    ? { platform: a.platform || '', title: a.title, url: a.url, reward: a.reward, start_date: a.start_date || '', end_date: a.end_date || '' }
    : { platform: '', title: '', url: '', reward: '', start_date: '', end_date: '' });
  showActivityModal.value = true;
}

async function saveActivity() {
  if (!activityForm.title.trim()) return alert('活动标题不能为空');
  const body = { ...activityForm, start_date: activityForm.start_date || null, end_date: activityForm.end_date || null };
  if (editingActivity.value) {
    await api.put(`/api/ai/activities/${editingActivity.value.id}`, body);
  } else {
    await api.post('/api/ai/activities', body);
  }
  showActivityModal.value = false;
  await loadAll();
}

async function removeActivity(a) {
  if (!confirm(`删除活动「${a.title}」？`)) return;
  await api.del(`/api/ai/activities/${a.id}`);
  await loadAll();
}

onMounted(loadAll);
</script>
