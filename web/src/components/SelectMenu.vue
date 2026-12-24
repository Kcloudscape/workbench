<template>
  <div ref="root" class="sm-wrap">
    <button ref="trigger" type="button" class="sm-trigger" :class="{ open }" @click="toggle">
      <span class="sm-label">{{ currentLabel }}</span>
      <span class="sm-arrow">▾</span>
    </button>
    <Teleport to="body">
      <Transition name="sm-pop">
        <div v-if="open" ref="list" class="sm-list" :style="listStyle">
          <button v-for="o in options" :key="o.value" type="button" class="sm-opt"
            :class="{ on: o.value === modelValue }" @click="pick(o)">{{ o.label }}</button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  modelValue: { type: [String, Number], default: null },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' }
});
const emit = defineEmits(['update:modelValue', 'change']);

const open = ref(false);
const root = ref(null);
const trigger = ref(null);
const list = ref(null);
const listStyle = ref({});
const currentLabel = computed(() => props.options.find(o => o.value === props.modelValue)?.label || props.placeholder);

// 列表挂到 body 并 fixed 定位，避免被卡片/弹窗的层叠上下文与 overflow 遮挡
function place() {
  const el = trigger.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const width = Math.max(r.width, 120);
  const gap = 6;
  const pad = 8;
  const maxH = 280;
  const below = window.innerHeight - r.bottom - gap - pad;
  const above = r.top - gap - pad;
  const listH = list.value ? list.value.scrollHeight : maxH;
  const openUp = below < Math.min(listH, 140) && above > below;
  const avail = Math.max(80, Math.min(maxH, openUp ? above : below));
  let left = r.left;
  if (left + width > window.innerWidth - pad) left = window.innerWidth - pad - width;
  if (left < pad) left = pad;
  const style = {
    position: 'fixed',
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${avail}px`,
    zIndex: 1500
  };
  if (openUp) style.bottom = `${window.innerHeight - r.top + gap}px`;
  else style.top = `${r.bottom + gap}px`;
  listStyle.value = style;
}

function toggle() {
  if (open.value) {
    open.value = false;
    return;
  }
  // 先完成一次布局测量再打开，保证能判断上下空间
  listStyle.value = {};
  open.value = true;
  nextTick(place);
}

function pick(o) {
  emit('update:modelValue', o.value);
  emit('change', o.value);
  open.value = false;
}

function onDoc(e) {
  if (!open.value) return;
  const t = e.target;
  if (root.value && root.value.contains(t)) return;
  if (list.value && list.value.contains(t)) return;
  open.value = false;
}

function onKey(e) {
  if (e.key === 'Escape' && open.value) open.value = false;
}

function onWin() {
  if (open.value) place();
}

onMounted(() => {
  document.addEventListener('click', onDoc);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onWin);
  window.addEventListener('scroll', onWin, true);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', onDoc);
  document.removeEventListener('keydown', onKey);
  window.removeEventListener('resize', onWin);
  window.removeEventListener('scroll', onWin, true);
});
</script>
