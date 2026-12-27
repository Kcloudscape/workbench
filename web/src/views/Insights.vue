<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">数据洞察</h1>
        <p class="page-sub">看清自己的工作节奏：记录趋势、项目与模块投入、类型构成，以及数据备份</p>
      </div>
      <div class="seg ins-range" style="margin-bottom:0;">
        <button v-for="d in ranges" :key="d" class="seg-btn" :class="{ on: days === d }" @click="days = d">{{ d }} 天</button>
      </div>
    </div>

    <!-- 洞察主卡：总量 + 趋势 + 亮点 -->
    <section class="card ins-hero anim-rise">
      <div class="ins-hero-main">
        <div class="ins-eyebrow">改动记录总量 · 近 {{ days }} 天</div>
        <div class="ins-hero-num-row">
          <span class="ins-hero-num">{{ totalLogs }}</span>
          <span class="ins-hero-unit">条</span>
          <span class="ins-delta" :class="delta.dir">{{ delta.text }}</span>
        </div>
        <div class="ins-hero-sub">
          <span>{{ rangeText || `近 ${days} 天` }}</span>
          <i class="ins-dot-sep"></i>
          <span>上期 {{ prevTotal }} 条</span>
          <i class="ins-dot-sep"></i>
          <span>活跃 {{ activeDays }} 天</span>
        </div>
      </div>
      <div class="ins-spark">
        <div class="ins-spark-head">
          <span class="small muted">每日走势</span>
          <span class="small muted">单日峰值 {{ topDay ? topDay.count : 0 }} 条</span>
        </div>
        <svg class="ins-spark-svg" :viewBox="`0 0 ${spark.W} ${spark.H}`" preserveAspectRatio="none" role="img" aria-label="每日改动记录走势">
          <defs>
            <linearGradient id="insSparkFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="rgba(91,155,221,0.38)" />
              <stop offset="100%" stop-color="rgba(91,155,221,0)" />
            </linearGradient>
          </defs>
          <path v-if="spark.area" :d="spark.area" fill="url(#insSparkFill)" />
          <path v-if="spark.line" :d="spark.line" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" />
          <circle v-if="spark.last" :cx="spark.last[0]" :cy="spark.last[1]" r="3" fill="var(--accent)" stroke="var(--surface-raised)" stroke-width="1.5" />
        </svg>
      </div>
      <div class="ins-highlights">
        <div class="ins-hl">
          <span class="ins-hl-label">投入最多项目</span>
          <span class="ins-hl-value" :title="topProject ? topProject.name : ''">{{ topProject ? topProject.name : '—' }}<i v-if="topProject">{{ topProject.count }} 条</i></span>
        </div>
        <div class="ins-hl">
          <span class="ins-hl-label">最活跃模块</span>
          <span class="ins-hl-value" :title="topModule ? topModule.name : ''">{{ topModule ? topModule.name : '—' }}<i v-if="topModule">{{ topModule.count }} 条</i></span>
        </div>
        <div class="ins-hl">
          <span class="ins-hl-label">主要改动类型</span>
          <span class="ins-hl-value">{{ topType ? topType.type : '—' }}<i v-if="topType">{{ topType.count }} 条 · {{ typePct(topType.count) }}%</i></span>
        </div>
        <div class="ins-hl">
          <span class="ins-hl-label">最活跃星期</span>
          <span class="ins-hl-value">{{ peakWeekday ? peakWeekday.label : '—' }}<i v-if="peakWeekday">{{ peakWeekday.count }} 条</i></span>
        </div>
      </div>
    </section>

    <!-- 关键数字 -->
    <section class="statstrip anim-rise" style="--d:1;">
      <div class="stat"><div class="stat-num">{{ activeDays }}</div><div class="stat-label">活跃天数</div></div>
      <div class="stat"><div class="stat-num">{{ avgPerActive.toFixed(1) }}</div><div class="stat-label">活跃日均记录</div></div>
      <div class="stat"><div class="stat-num">{{ topDay ? topDay.count : 0 }}</div><div class="stat-label">单日最高</div></div>
      <div class="stat"><div class="stat-num">{{ insights.todosDone ?? 0 }}</div><div class="stat-label">完成待办</div></div>
      <div class="stat"><div class="stat-num">{{ insights.checkin?.streak ?? 0 }}</div><div class="stat-label">连续打卡</div></div>
    </section>

    <div class="ins-grid">
      <!-- 每日改动记录 -->
      <section class="card ins-card ins-span2 anim-rise" style="--d:2;">
        <div class="ins-card-head">
          <div class="ins-card-title">每日改动记录</div>
          <div class="small muted">{{ rangeText }} · 共 {{ totalLogs }} 条</div>
        </div>
        <div v-if="totalLogs" class="ins-chart-row">
          <div class="ins-chart-y">
            <span>{{ maxDaily }}</span>
            <span>{{ Math.max(1, Math.round(maxDaily / 2)) }}</span>
            <span>0</span>
          </div>
          <div class="ins-chart" @mouseleave="hoverIdx = -1">
            <div class="ins-plot">
              <div class="ins-grid-lines" aria-hidden="true"><i></i><i></i><i></i></div>
              <div class="ins-bars">
                <div v-for="(d, i) in chartBars" :key="d.date" class="ins-bar-col" :class="{ hot: hoverIdx === i }"
                  @mouseenter="hoverIdx = i">
                  <div v-if="hoverIdx === i" class="ins-tip" :class="{ edgeL: i < 2, edgeR: i > chartBars.length - 3 }"
                    :style="{ bottom: `calc(${d.h}% + 6px)` }">
                    <b>{{ d.date.slice(5) }}</b> · {{ d.count }} 条
                  </div>
                  <div class="ins-bar" :class="{ zero: !d.count }" :style="{ height: d.h + '%' }"></div>
                </div>
              </div>
            </div>
            <div class="ins-x-labels" aria-hidden="true">
              <span v-for="d in chartBars" :key="d.date" class="ins-x-label">{{ d.showLabel ? d.short : '' }}</span>
            </div>
          </div>
        </div>
        <div v-else class="empty" style="padding:36px 0;">期内没有改动记录，去项目里记一条吧</div>
      </section>

      <!-- 项目投入 -->
      <section class="card ins-card anim-rise" style="--d:3;">
        <div class="ins-card-head">
          <div class="ins-card-title">项目投入</div>
          <div class="small muted">按改动记录数</div>
        </div>
        <div v-if="insights.byProject?.length" class="ins-rank">
          <div v-for="p in insights.byProject" :key="p.name" class="ins-rank-row" :title="`${p.name} · ${p.count} 条`">
            <span class="ins-rank-name">{{ p.name }}</span>
            <div class="ins-rank-track"><div class="ins-rank-fill" :style="{ width: pct(p.count, insights.byProject[0].count) + '%' }"></div></div>
            <span class="ins-rank-num"><b>{{ p.count }}</b> · {{ pct(p.count, totalLogs) }}%</span>
          </div>
        </div>
        <div v-else class="empty" style="padding:28px 0;">期内没有改动记录</div>
      </section>

      <!-- 记录类型构成 -->
      <section class="card ins-card anim-rise" style="--d:4;">
        <div class="ins-card-head">
          <div class="ins-card-title">记录类型构成</div>
          <div class="small muted">共 {{ totalLogs }} 条</div>
        </div>
        <template v-if="insights.byType?.length">
          <div class="ins-stack">
            <div v-for="t in insights.byType" :key="t.type" class="ins-stack-seg"
              :style="{ width: Math.max(1.5, typePct(t.count)) + '%', background: typeColor(t.type) }"
              :title="`${t.type} · ${t.count} 条`"></div>
          </div>
          <div class="ins-type-list">
            <div v-for="t in insights.byType" :key="t.type" class="ins-type-row">
              <span class="ins-type-dot" :style="{ background: typeColor(t.type) }"></span>
              <span class="ins-type-name">{{ t.type }}</span>
              <span class="ins-type-count">{{ t.count }} 条</span>
              <span class="ins-type-pct">{{ typePct(t.count) }}%</span>
            </div>
          </div>
        </template>
        <div v-else class="empty" style="padding:28px 0;">期内没有改动记录</div>
      </section>

      <!-- 模块投入 -->
      <section class="card ins-card anim-rise" style="--d:5;">
        <div class="ins-card-head">
          <div class="ins-card-title">模块投入</div>
          <div class="small muted">Top {{ Math.min(8, insights.byModule?.length || 0) || '' }}</div>
        </div>
        <div v-if="insights.byModule?.length" class="ins-rank">
          <div v-for="m in insights.byModule" :key="m.name" class="ins-rank-row" :title="`${m.name} · ${m.count} 条`">
            <span class="ins-rank-name">{{ m.name }}</span>
            <div class="ins-rank-track"><div class="ins-rank-fill module" :style="{ width: pct(m.count, insights.byModule[0].count) + '%' }"></div></div>
            <span class="ins-rank-num"><b>{{ m.count }}</b> · {{ pct(m.count, totalLogs) }}%</span>
          </div>
        </div>
        <div v-else class="empty" style="padding:20px 0;">暂无模块统计<br /><span class="small">给改动记录选择归属模块后，这里会按模块汇总</span></div>
        <div v-if="insights.unassigned" class="small muted" style="margin-top:12px;">另有 {{ insights.unassigned }} 条记录未归属模块</div>
      </section>

      <!-- 星期节奏 -->
      <section class="card ins-card anim-rise" style="--d:6;">
        <div class="ins-card-head">
          <div class="ins-card-title">星期节奏</div>
          <div class="small muted">{{ peakWeekday ? `${peakWeekday.label} 最活跃` : '暂无数据' }}</div>
        </div>
        <div v-if="totalLogs" class="ins-weekday">
          <div v-for="w in weekday" :key="w.label" class="ins-wd-col"
            :class="{ peak: !!peakWeekday && w.label === peakWeekday.label }" :title="`${w.label} · ${w.count} 条`">
            <span class="ins-wd-num">{{ w.count || '' }}</span>
            <div class="ins-wd-track"><div class="ins-wd-bar" :style="{ height: wdHeight(w.count) + '%' }"></div></div>
            <span class="ins-wd-label">{{ w.label }}</span>
          </div>
        </div>
        <div v-else class="empty" style="padding:28px 0;">期内没有改动记录</div>
      </section>

      <!-- 备份与导出 -->
      <section class="card ins-backup ins-span2 anim-rise" style="--d:7;">
        <div class="ins-backup-info">
          <div class="ins-card-title">备份与导出</div>
          <p class="small muted">数据都在本地 SQLite 里；定期导出备份，或把改动记录带走分析</p>
        </div>
        <div class="ins-backup-acts">
          <a class="btn small primary" href="/api/backup" download>下载数据库备份</a>
          <a class="btn small" href="/api/export/logs.csv" download>导出改动记录 CSV</a>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { api } from '../api';

const ranges = [7, 30, 90];
const days = ref(30);
const insights = ref({});
const hoverIdx = ref(-1);

const TYPE_META = {
  '功能建设': { cls: 't1', color: 'var(--accent)' },
  '功能修改': { cls: 't2', color: 'var(--warning)' },
  '缺陷修复': { cls: 't3', color: 'var(--danger)' },
  '优化重构': { cls: 't4', color: 'var(--success)' },
  '其他': { cls: 't5', color: 'rgba(255,255,255,0.32)' }
};
function typeColor(t) { return (TYPE_META[t] || TYPE_META['其他']).color; }
function pct(v, base) { return base ? Math.round((v / base) * 100) : 0; }

const daily = computed(() => insights.value.daily || []);
const totalLogs = computed(() => insights.value.total ?? daily.value.reduce((s, d) => s + d.count, 0));
const prevTotal = computed(() => insights.value.prevTotal ?? 0);
const activeDays = computed(() => daily.value.filter(d => d.count > 0).length);
const avgPerActive = computed(() => (activeDays.value ? totalLogs.value / activeDays.value : 0));

const rangeText = computed(() => {
  const r = insights.value.range;
  return r && r.start ? `${r.start} ~ ${r.end}` : '';
});

const delta = computed(() => {
  const cur = totalLogs.value, prev = prevTotal.value;
  if (!prev && !cur) return { text: '与上期持平', dir: 'flat' };
  if (!prev) return { text: '上期无记录', dir: 'up' };
  const p = Math.round(((cur - prev) / prev) * 100);
  if (p === 0) return { text: '与上期持平', dir: 'flat' };
  return { text: `${p > 0 ? '↑' : '↓'} ${Math.abs(p)}% 较上期`, dir: p > 0 ? 'up' : 'down' };
});

// 补齐区间内没有记录的日期，保证柱状图与走势连续
function dateList(start, end) {
  const out = [];
  const d = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  const p = n => String(n).padStart(2, '0');
  while (d <= e) {
    out.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const dailyFull = computed(() => {
  const r = insights.value.range;
  if (!r || !r.start || !r.end) return daily.value;
  const map = new Map(daily.value.map(d => [d.date, d.count]));
  return dateList(r.start, r.end).map(date => ({ date, count: map.get(date) || 0 }));
});

const maxDaily = computed(() => Math.max(1, ...dailyFull.value.map(d => d.count)));

const chartBars = computed(() => {
  const list = dailyFull.value;
  if (!list.length) return [];
  const max = maxDaily.value;
  const step = Math.max(1, Math.ceil(list.length / 7));
  return list.map((d, i) => ({
    date: d.date,
    count: d.count,
    h: d.count ? Math.max(7, Math.round((d.count / max) * 100)) : 0,
    showLabel: i % step === 0 || i === list.length - 1,
    short: d.date.slice(5)
  }));
});

const spark = computed(() => {
  const list = dailyFull.value;
  const W = 360, H = 96, PAD = 7;
  if (!list.length) return { W, H, line: '', area: '', last: null };
  const max = Math.max(1, ...list.map(d => d.count));
  const n = list.length;
  const pts = list.map((d, i) => {
    const x = n === 1 ? W / 2 : PAD + (i / (n - 1)) * (W - PAD * 2);
    const y = H - PAD - (d.count / max) * (H - PAD * 2);
    return [x, y];
  });
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${H} L${pts[0][0].toFixed(1)},${H} Z`;
  return { W, H, line, area, last: pts[pts.length - 1] };
});

const topDay = computed(() => {
  const hit = dailyFull.value.reduce((best, d) => (d.count > (best ? best.count : 0) ? d : best), null);
  return hit && hit.count ? hit : null;
});
const topProject = computed(() => (insights.value.byProject || [])[0] || null);
const topModule = computed(() => (insights.value.byModule || [])[0] || null);
const topType = computed(() => {
  const list = (insights.value.byType || []).slice().sort((a, b) => b.count - a.count);
  return list[0] || null;
});
const weekday = computed(() => insights.value.weekday || []);
const peakWeekday = computed(() => {
  const hit = weekday.value.reduce((best, w) => (w.count > (best ? best.count : 0) ? w : best), null);
  return hit && hit.count ? hit : null;
});
const wdMax = computed(() => Math.max(1, ...weekday.value.map(w => w.count)));
function wdHeight(c) { return c ? Math.max(8, Math.round((c / wdMax.value) * 100)) : 0; }

const typeTotal = computed(() => (insights.value.byType || []).reduce((s, t) => s + t.count, 0) || 1);
function typePct(c) { return Math.round((c / typeTotal.value) * 100); }

async function load() {
  try {
    insights.value = await api.get(`/api/insights?days=${days.value}`);
  } catch (e) {
    insights.value = {};
  }
}

watch(days, () => { hoverIdx.value = -1; load(); });
onMounted(load);
</script>
