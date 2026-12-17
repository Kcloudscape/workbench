<template>
  <div>
    <h1 class="page-title">{{ title }}</h1>
    <p class="page-sub">{{ desc }}</p>
    <div class="card empty">该模块尚未开放，按开发节奏排期中</div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
const route = useRoute();
const title = computed(() => route.meta.title);
const desc = computed(() => route.meta.desc || '');
</script>
