<template>
  <div ref="root" class="dp-wrap">
    <button type="button" class="dp-trigger" :class="{ open }" @click="toggle">
      <span class="dp-ico">▦</span>
      <span class="dp-label">{{ modelValue || '选择日期' }}</span>
      <span class="sm-arrow" :class="{ open }">▾</span>
    </button>
    <Transition name="sm-pop">
      <div v-if="open" class="dp-panel">
        <div class="dp-head">
          <button type="button" class="dp-nav" title="上一年" @click="shiftMonth(-12)">«</button>
          <button type="button" class="dp-nav" title="上一月" @click="shiftMonth(-1)">‹</button>
          <span class="dp-title">{{ view.y }} 年 {{ view.m + 1 }} 月</span>
          <button type="button" class="dp-nav" title="下一月" @click="shiftMonth(1)">›</button>
          <button type="button" class="dp-nav" title="下一年" @click="shiftMonth(12)">»</button>
        </div>
        <div class="dp-grid">
          <span v-for="w in WEEK" :key="w" class="dp-wk">{{ w }}</span>
          <button v-for="c in cells" :key="c.key" type="button" class="dp-cell"
            :class="{ out: c.out, today: c.today, sel: c.key === modelValue, dis: c.dis }"
            :disabled="c.dis" @click="pick(c)">
            {{ c.day }}
            <i v-if="c.marked" class="dp-dot"></i>
          </button>
        </div>
        <div class="dp-foot">
          <button type="button" class="btn tiny" @click="quick(-1)">昨天</button>
          <button type="button" class="btn tiny" @click="quick(0)">今天</button>
          <div style="flex:1;"></div>
          <button type="button" class="btn tiny" @click="clearVal">清除</button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  marked: { type: Array, default: () => [] },   // 需要打点的日期 YYYY-MM-DD
  max: { type: String, default: '' }            // 该日期之后禁用（默认今天）
});
const emit = defineEmits(['update:modelValue', 'change']);

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const open = ref(false);
const root = ref(null);
const now = new Date();
const view = reactive({ y: now.getFullYear(), m: now.getMonth() });

function fmt(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const markedSet = computed(() => new Set(props.marked));
const maxStr = computed(() => props.max || fmt(new Date()));
const todayStr = fmt(new Date());

const cells = computed(() => {
  const first = new Date(view.y, view.m, 1);
  const start = new Date(first);
  start.setDate(start.getDate() - start.getDay()); // 对齐周日
  const arr = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = fmt(d);
    arr.push({
      key,
      day: d.getDate(),
      out: d.getMonth() !== view.m,
      today: key === todayStr,
      dis: key > maxStr.value,
      marked: markedSet.value.has(key)
    });
  }
  return arr;
});

function toggle() {
  if (!open.value && props.modelValue) {
    const [y, m] = props.modelValue.split('-').map(Number);
    if (y && m) { view.y = y; view.m = m - 1; }
  }
  open.value = !open.value;
}

function shiftMonth(n) {
  const d = new Date(view.y, view.m + n, 1);
  view.y = d.getFullYear();
  view.m = d.getMonth();
}

function pick(c) {
  emit('update:modelValue', c.key);
  emit('change', c.key);
  open.value = false;
}

function quick(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const key = fmt(d);
  emit('update:modelValue', key);
  emit('change', key);
  open.value = false;
}

function clearVal() {
  emit('update:modelValue', '');
  emit('change', '');
  open.value = false;
}

function onDoc(e) {
  if (root.value && !root.value.contains(e.target)) open.value = false;
}
onMounted(() => document.addEventListener('click', onDoc));
onBeforeUnmount(() => document.removeEventListener('click', onDoc));
</script>
