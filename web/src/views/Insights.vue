<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">数据洞察</h1>
        <p class="page-sub">看清自己的工作节奏：记录分布、项目投入、类型构成，以及数据备份</p>
      </div>
      <div class="seg" style="margin-bottom:0;">
        <button v-for="d in ranges" :key="d" class="seg-btn" :class="{ on: days === d }" @click="days = d">{{ d }} 天</button>
      </div>
    </div>

    <!-- 关键数字 -->
    <section class="statstrip anim-rise">
      <div class="stat"><div class="stat-num">{{ insights.checkin?.streak ?? 0 }}</div><div class="stat-label">连续打卡天数</div></div>
      <div class="stat"><div class="stat-num">{{ insights.checkin?.total ?? 0 }}</div><div class="stat-label">累计打卡</div></div>
      <div class="stat"><div class="stat-num">{{ insights.todosDone ?? 0 }}</div><div class="stat-label">完成待办</div></div>
      <div class="stat"><div class="stat-num">{{ totalLogs }}</div><div class="stat-label">期内改动记录</div></div>
      <div class="stat"><div class="stat-num">{{ activeDays }}</div><div class="stat-label">活跃天数</div></div>
    </section>

    <div class="ins-grid">
      <!-- 每日记录柱状图 -->
      <section class="card ins-card anim-rise" style="--d:1;">
        <div style="font-weight:500;margin-bottom:14px;">每日改动记录 <span class="small muted">近 {{ days }} 天</span></div>
        <div class="ins-bars">
          <div v-for="(d, i) in dailyBars" :key="d.date" class="ins-bar-col" :title="`${d.date} · ${d.count} 条`">
            <div class="ins-bar" :style="{ height: d.h + '%', background: d.count ? 'var(--accent)' : 'var(--hairline)' }"></div>
            <span v-if="d.showLabel" class="ins-bar-label">{{ d.label }}</span>
          </div>
        </div>
      </section>

      <!-- 项目投入 -->
      <section class="card ins-card anim-rise" style="--d:2;">
        <div style="font-weight:500;margin-bottom:14px;">项目投入 <span class="small muted">按改动记录数</span></div>
        <div v-if="insights.byProject?.length" class="ins-hbars">
          <div v-for="p in insights.byProject" :key="p.name" class="ins-hbar-row">
            <span class="ins-hbar-name">{{ p.name }}</span>
            <div class="ins-hbar-track"><div class="ins-hbar-fill" :style="{ width: pct(p.count, insights.byProject[0].count) + '%' }"></div></div>
            <span class="ins-hbar-num">{{ p.count }}</span>
          </div>
        </div>
        <div v-else class="empty">期内没有改动记录</div>
      </section>

      <!-- 类型构成 -->
      <section class="card ins-card anim-rise" style="--d:3;">
        <div style="font-weight:500;margin-bottom:14px;">记录类型构成</div>
        <div v-if="insights.byType?.length" class="ins-types">
          <div v-for="t in insights.byType" :key="t.type" class="ins-type-row">
            <span class="tag" :class="typeClass(t.type)">{{ t.type }}</span>
            <div class="ins-hbar-track" style="flex:1;"><div class="ins-hbar-fill" :style="{ width: pct(t.count, insights.byType[0].count) + '%' }"></div></div>
            <span class="ins-hbar-num">{{ pct(t.count, totalLogs) }}%</span>
          </div>
        </div>
        <div v-else class="empty">期内没有改动记录</div>
      </section>

      <!-- 备份与导出 -->
      <section class="card ins-card anim-rise" style="--d:4;">
        <div style="font-weight:500;margin-bottom:8px;">备份与导出</div>
        <p class="small muted" style="margin-bottom:12px;">数据都在本地 SQLite 里；定期导出备份，或把改动记录带走分析</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <a class="btn small primary" href="/api/backup" download>下载数据库备份</a>
          <a class="btn small" href="/api/export/logs.csv" download>导出改动记录 CSV</a>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { api } from '../api';

const ranges = [7, 30, 90];
const days = ref(30);
const insights = ref({});

const totalLogs = computed(() => (insights.value.daily || []).reduce((s, d) => s + d.count, 0));
const activeDays = computed(() => (insights.value.daily || []).filter(d => d.count > 0).length);

const dailyBars = computed(() => {
  const list = insights.value.daily || [];
  if (!list.length) return [];
  const max = Math.max(...list.map(d => d.count), 1);
  const step = Math.max(1, Math.ceil(list.length / 6));
  return list.map((d, i) => ({
    date: d.date,
    count: d.count,
    h: Math.max(d.count ? 6 : 2, Math.round((d.count / max) * 100)),
    showLabel: i % step === 0,
    label: d.date.slice(5)
  }));
});

function pct(v, base) { return base ? Math.round((v / base) * 100) : 0; }
function typeClass(t) {
  return { '功能建设': 't1', '功能修改': 't2', '缺陷修复': 't3', '优化重构': 't4', '其他': 't5' }[t] || 't5';
}

async function load() {
  insights.value = await api.get(`/api/insights?days=${days.value}`);
}

onMounted(load);
</script>
