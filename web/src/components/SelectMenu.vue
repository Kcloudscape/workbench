<template>
  <div ref="root" class="sm-wrap">
    <button type="button" class="sm-trigger" :class="{ open }" @click="open = !open">
      <span class="sm-label">{{ currentLabel }}</span>
      <span class="sm-arrow">▾</span>
    </button>
    <Transition name="sm-pop">
      <div v-if="open" class="sm-list">
        <button v-for="o in options" :key="o.value" type="button" class="sm-opt"
          :class="{ on: o.value === modelValue }" @click="pick(o)">{{ o.label }}</button>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';

const props = defineProps({
  modelValue: { type: [String, Number], default: null },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: '请选择' }
});
const emit = defineEmits(['update:modelValue', 'change']);

const open = ref(false);
const root = ref(null);
const currentLabel = computed(() => props.options.find(o => o.value === props.modelValue)?.label || props.placeholder);

function pick(o) {
  emit('update:modelValue', o.value);
  emit('change', o.value);
  open.value = false;
}

function onDoc(e) {
  if (root.value && !root.value.contains(e.target)) open.value = false;
}
onMounted(() => document.addEventListener('click', onDoc));
onBeforeUnmount(() => document.removeEventListener('click', onDoc));
</script>
