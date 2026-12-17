<template>
  <div class="app">
    <aside class="sidebar">
      <div class="brand">工作台</div>
      <router-link v-for="m in workModules" :key="m.path" :to="m.path" class="nav-item"
        :class="{ active: $route.path === m.path }">
        <span class="nav-icon">{{ m.icon }}</span>{{ m.title }}
      </router-link>
    </aside>
    <main class="main">
      <router-view />
    </main>
  </div>
</template>

<script setup>
const workModules = [
  { path: '/', title: '项目驾驶舱', icon: '工' },
  { path: '/reports', title: '报告中心', icon: '报' },
  { path: '/notes', title: '备忘与分析', icon: '备' },
  { path: '/ai-radar', title: 'AI 活动雷达', icon: 'AI' }
];
</script>
